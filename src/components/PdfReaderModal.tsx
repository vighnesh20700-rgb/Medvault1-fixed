import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCw,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { GuideItem } from '../types';
import { formatDate, getSpecialtyMeta } from '../utils/guides';
import { fetchPdfBuffer } from '../utils/pdfCache';
import { AiTierBadge } from './GuideCard';
import {
  READER_MAX_ZOOM,
  READER_MIN_ZOOM,
  READER_ZOOM_STEP,
  clampPage,
  computeFitWidthScale,
  computeOptimalRenderDimensions,
  formatPageProgress,
  isPageInRenderWindow,
  isValidDriveFileId,
  parsePageInput,
  rotateNext,
  selectMostVisiblePage,
  shouldRetainCanvas,
  stepZoom,
} from '../utils/reader';

GlobalWorkerOptions.workerSrc = workerUrl;

const RENDER_WINDOW_RADIUS = 2;
const RETAIN_CANVAS_RADIUS = 4;
const PROGRESS_DEBOUNCE_MS = 500;
const ZOOM_RENDER_DEBOUNCE_MS = 120;

interface PdfReaderModalProps {
  guide: GuideItem | null;
  isPinned: boolean;
  defaultDim: boolean;
  initialPage?: number;
  onProgress?: (guideId: string, page: number, numPages: number) => void;
  onClose: () => void;
  onTogglePin: (id: string) => void;
}

interface PdfPageItemProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  visualScale: number;
  renderScale: number;
  rotation: number;
  inRenderWindow: boolean;
  retainCanvas: boolean;
  baseWidth: number;
  baseHeight: number;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageItem = memo(function PdfPageItem({
  pdf,
  pageNumber,
  visualScale,
  renderScale,
  rotation,
  inRenderWindow,
  retainCanvas,
  baseWidth,
  baseHeight,
  registerPageEl,
}: PdfPageItemProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastRenderKeyRef = useRef<string | null>(null);
  const [pageRatio, setPageRatio] = useState<{ w: number; h: number } | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      wrapperRef.current = node;
      registerPageEl(pageNumber, node);
    },
    [pageNumber, registerPageEl]
  );

  // Release GPU bitmap promptly when page scrolls far outside the active window
  useEffect(() => {
    if (retainCanvas) return;
    const canvas = canvasRef.current;
    if (canvas && (canvas.width !== 0 || canvas.height !== 0)) {
      canvas.width = 0;
      canvas.height = 0;
      lastRenderKeyRef.current = null;
    }
  }, [retainCanvas]);

  // Rasterize only pages within the active render window at full sharp pixel resolution
  useEffect(() => {
    if (!inRenderWindow) return;
    const dpr = window.devicePixelRatio || 1;
    const renderKey = `${renderScale.toFixed(3)}|${rotation}|${dpr.toFixed(2)}`;
    if (lastRenderKeyRef.current === renderKey) {
      const canvas = canvasRef.current;
      if (canvas && canvas.width > 0 && canvas.height > 0) return;
    }

    let cancelled = false;
    let activeTask: RenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseVp = page.getViewport({ scale: 1, rotation });
        if (!cancelled) {
          setPageRatio((prev) =>
            prev && prev.w === baseVp.width && prev.h === baseVp.height
              ? prev
              : { w: baseVp.width, h: baseVp.height }
          );
        }

        const { targetW, targetH, renderScale: fullScale } = computeOptimalRenderDimensions(
          baseVp.width,
          baseVp.height,
          renderScale,
          dpr
        );
        const viewport = page.getViewport({ scale: fullScale, rotation });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        activeTask = page.render({
          canvas,
          viewport,
          intent: 'display',
        });
        await activeTask.promise;
        if (!cancelled) {
          lastRenderKeyRef.current = renderKey;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'RenderingCancelledException') {
          return;
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      if (activeTask) {
        activeTask.cancel();
      }
    };
  }, [pdf, pageNumber, renderScale, rotation, inRenderWindow]);

  const rotated = rotation === 90 || rotation === 270;
  const naturalW = pageRatio ? pageRatio.w : rotated ? baseHeight : baseWidth;
  const naturalH = pageRatio ? pageRatio.h : rotated ? baseWidth : baseHeight;
  const displayW = Math.max(1, Math.round(naturalW * visualScale));
  const displayH = Math.max(1, Math.round(naturalH * visualScale));

  return (
    <div
      ref={setRef}
      data-pdf-page={pageNumber}
      className="relative mx-auto bg-white rounded-md shadow-sm ring-1 ring-slate-900/10 overflow-hidden shrink-0"
      style={{
        width: displayW,
        height: displayH,
        contain: 'layout paint style',
      }}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        aria-label={`Page ${pageNumber}`}
      />
      <div className="sr-only">Page {pageNumber}</div>
    </div>
  );
});

interface PdfThumbnailProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  onSelect: (pageNumber: number) => void;
}

const PdfThumbnail = memo(function PdfThumbnail({
  pdf,
  pageNumber,
  active,
  onSelect,
}: PdfThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 8);

  useEffect(() => {
    const el = buttonRef.current;
    if (!el || visible) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '200px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let activeTask: RenderTask | null = null;

    const draw = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const targetWidth = 96;
        const scale = targetWidth / base.width;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 2.5);
        const viewport = page.getViewport({ scale: scale * dpr });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.width = `${Math.round(targetWidth)}px`;
        canvas.style.height = `${Math.round(base.height * scale)}px`;
        activeTask = page.render({
          canvas,
          viewport,
          intent: 'display',
        });
        await activeTask.promise;
      } catch (err) {
        if (err instanceof Error && err.name === 'RenderingCancelledException') {
          return;
        }
      }
    };

    void draw();
    return () => {
      cancelled = true;
      if (activeTask) activeTask.cancel();
    };
  }, [pdf, pageNumber, visible]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => onSelect(pageNumber)}
      aria-label={`Jump to page ${pageNumber}`}
      aria-current={active ? 'page' : undefined}
      className={`group flex flex-col items-center gap-1.5 w-full p-2 rounded-xl transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
        active
          ? 'bg-teal-50 dark:bg-teal-950/60 ring-2 ring-teal-500/80'
          : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
      }`}
    >
      <div className="bg-white rounded shadow-sm ring-1 ring-slate-900/10 overflow-hidden min-h-[116px] min-w-[88px] flex items-center justify-center">
        <canvas ref={canvasRef} className="block" />
      </div>
      <span
        className={`text-[11px] font-mono tabular-nums ${
          active
            ? 'font-bold text-teal-700 dark:text-teal-300'
            : 'text-slate-600 dark:text-slate-400'
        }`}
      >
        {pageNumber}
      </span>
    </button>
  );
});

export function PdfReaderModal({
  guide,
  isPinned,
  defaultDim,
  initialPage = 1,
  onProgress,
  onClose,
  onTogglePin,
}: PdfReaderModalProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [baseSize, setBaseSize] = useState<{ w: number; h: number }>({ w: 612, h: 792 });
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [renderScale, setRenderScale] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [dim, setDim] = useState(defaultDim);
  const [fullscreen, setFullscreen] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const currentPageRef = useRef<number>(1);
  currentPageRef.current = currentPage;
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const visibleRatiosRef = useRef<Map<number, number>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const initialPageRef = useRef<number>(initialPage);
  const resumedGuideRef = useRef<string | null>(null);

  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const pendingProgressRef = useRef<{ guideId: string; page: number; numPages: number } | null>(null);
  const progressTimerRef = useRef<number | null>(null);

  // Capture initial page only when switching guides so debounced history updates don't overwrite it
  const prevGuideIdRef = useRef<string | null>(null);
  if (guide?.id !== prevGuideIdRef.current) {
    prevGuideIdRef.current = guide?.id ?? null;
    initialPageRef.current = initialPage;
  }

  const flushProgress = useCallback(() => {
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    const pending = pendingProgressRef.current;
    if (pending) {
      pendingProgressRef.current = null;
      onProgressRef.current?.(pending.guideId, pending.page, pending.numPages);
    }
  }, []);

  const scheduleProgress = useCallback((guideId: string, page: number, total: number) => {
    pendingProgressRef.current = { guideId, page, numPages: total };
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
    }
    progressTimerRef.current = window.setTimeout(() => {
      progressTimerRef.current = null;
      const pending = pendingProgressRef.current;
      if (pending) {
        pendingProgressRef.current = null;
        onProgressRef.current?.(pending.guideId, pending.page, pending.numPages);
      }
    }, PROGRESS_DEBOUNCE_MS);
  }, []);

  // Debounce canvas rasterization during rapid zoom clicks or window resizes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRenderScale(zoom);
    }, ZOOM_RENDER_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [zoom]);

  // Flush unsaved reading progress on unmount
  useEffect(() => {
    return () => {
      flushProgress();
    };
  }, [flushProgress]);

  // Reset reader state when opening a different guide
  useEffect(() => {
    flushProgress();
    setDim(defaultDim);
    setFullscreen(false);
    setRotation(0);
    setCurrentPage(1);
    setPageInput('1');
    setFitMode(true);
    setShowThumbnails(false);
    resumedGuideRef.current = null;
    visibleRatiosRef.current.clear();
  }, [guide?.id, defaultDim, flushProgress]);

  // Load PDF using in-memory LRU buffer cache into pdf.js (no external iframe / no external viewer)
  useEffect(() => {
    if (!guide) {
      setPdfDoc(null);
      setNumPages(0);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    if (!isValidDriveFileId(guide.id)) {
      setErrorMsg('This guide identifier cannot be loaded inside the reader.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    let loadingTask: ReturnType<typeof getDocument> | null = null;

    setLoading(true);
    setErrorMsg(null);
    setLoadProgress(12);
    setPdfDoc(null);
    setNumPages(0);

    const run = async () => {
      try {
        const buffer = await fetchPdfBuffer(guide.id, (pct) => {
          if (!cancelled) setLoadProgress(pct);
        });
        if (cancelled) return;

        loadingTask = getDocument({
          data: new Uint8Array(buffer),
          enableXfa: false,
          useSystemFonts: true,
          standardFontDataUrl: '/pdf-standard-fonts/',
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        loadedDoc = doc;
        const firstPage = await doc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }

        const startPage = clampPage(initialPageRef.current, doc.numPages);
        const el = viewportRef.current;
        const initialScale = el
          ? computeFitWidthScale(
              Math.min(el.clientWidth, 920),
              vp.width,
              window.innerWidth < 640 ? 20 : 48
            )
          : 1;

        setBaseSize({ w: vp.width, h: vp.height });
        setZoom(initialScale);
        setRenderScale(initialScale);
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(startPage);
        setPageInput(String(startPage));
        setLoadProgress(100);
        setLoading(false);
        scheduleProgress(guide.id, startPage, doc.numPages);
      } catch (err) {
        if (cancelled) return;
        const detail =
          err instanceof Error && err.message
            ? 'Unable to load this guide right now. Please try again.'
            : 'Unable to load this guide right now.';
        setErrorMsg(detail);
        setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (loadedDoc) {
        loadedDoc.cleanup(true);
      }
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [guide?.id, reloadSeq, scheduleProgress]);

  // Single shared IntersectionObserver for all pages (replaces 2 observers per page)
  useEffect(() => {
    const root = viewportRef.current;
    if (!root || !pdfDoc || !guide) return;

    const ratios = visibleRatiosRef.current;
    ratios.clear();
    const guideId = guide.id;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const rawPage = (entry.target as HTMLElement).dataset.pdfPage;
          const pageNum = Number(rawPage);
          if (!Number.isInteger(pageNum) || pageNum < 1) continue;
          if (entry.isIntersecting && entry.intersectionRatio > 0) {
            ratios.set(pageNum, entry.intersectionRatio);
          } else {
            ratios.delete(pageNum);
          }
        }
        const mostVisible = selectMostVisiblePage(ratios);
        if (mostVisible !== null && currentPageRef.current !== mostVisible) {
          currentPageRef.current = mostVisible;
          setCurrentPage(mostVisible);
          setPageInput(String(mostVisible));
          scheduleProgress(guideId, mostVisible, numPages);
        }
      },
      {
        root,
        threshold: [0.15, 0.35, 0.55, 0.75],
      }
    );

    observerRef.current = observer;
    for (const el of pageElsRef.current.values()) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
      observerRef.current = null;
      ratios.clear();
    };
  }, [pdfDoc, guide?.id, numPages, scheduleProgress]);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    const map = pageElsRef.current;
    const prev = map.get(pageNumber);
    if (prev && prev !== el) {
      observerRef.current?.unobserve(prev);
      visibleRatiosRef.current.delete(pageNumber);
    }
    if (el) {
      map.set(pageNumber, el);
      observerRef.current?.observe(el);
    } else {
      map.delete(pageNumber);
    }
  }, []);

  // Fit-to-width auto sizing (rAF + debounced to prevent resize thrashing)
  const applyFitWidth = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const rotated = rotation === 90 || rotation === 270;
    const effectiveWidth = rotated ? baseSize.h : baseSize.w;
    const padding = window.innerWidth < 640 ? 20 : 48;
    const maxContainer = Math.min(el.clientWidth, 920);
    const nextZoom = computeFitWidthScale(maxContainer, effectiveWidth, padding);
    setZoom((prev) => (Math.abs(prev - nextZoom) < 0.01 ? prev : nextZoom));
  }, [baseSize.w, baseSize.h, rotation]);

  useEffect(() => {
    if (!guide || !fitMode || !pdfDoc) return;
    applyFitWidth();
    const el = viewportRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        applyFitWidth();
      });
    });
    ro.observe(el);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [guide, fitMode, pdfDoc, applyFitWidth, showThumbnails, fullscreen]);

  // Scroll once to saved page after document renders
  useEffect(() => {
    if (!guide || !pdfDoc || numPages <= 0) return;
    if (resumedGuideRef.current === guide.id) return;
    resumedGuideRef.current = guide.id;
    const target = clampPage(initialPageRef.current, numPages);
    if (target > 1) {
      const raf = window.requestAnimationFrame(() => {
        const pageEl = pageElsRef.current.get(target);
        if (pageEl) {
          pageEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [guide, pdfDoc, numPages]);

  const jumpToPage = useCallback(
    (targetPage: number) => {
      const next = clampPage(targetPage, numPages);
      setCurrentPage(next);
      setPageInput(String(next));
      if (guide && numPages > 0) {
        scheduleProgress(guide.id, next, numPages);
      }
      const pageEl = pageElsRef.current.get(next);
      if (pageEl) {
        pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [guide, numPages, scheduleProgress]
  );

  const handleThumbSelect = useCallback(
    (p: number) => {
      jumpToPage(p);
      if (window.innerWidth < 640) setShowThumbnails(false);
    },
    [jumpToPage]
  );

  const handleZoomOut = useCallback(() => {
    setFitMode(false);
    setZoom((z) => stepZoom(z, -READER_ZOOM_STEP));
  }, []);

  const handleZoomIn = useCallback(() => {
    setFitMode(false);
    setZoom((z) => stepZoom(z, READER_ZOOM_STEP));
  }, []);

  const handleFitWidth = useCallback(() => {
    setFitMode(true);
    applyFitWidth();
  }, [applyFitWidth]);

  const handleRotate = useCallback(() => {
    setRotation((r) => rotateNext(r));
  }, []);

  const handleClose = useCallback(() => {
    flushProgress();
    onClose();
  }, [flushProgress, onClose]);

  // Reader keyboard shortcuts
  useEffect(() => {
    if (!guide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (inField) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (numPages > 0) jumpToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (numPages > 0) jumpToPage(currentPage - 1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleFitWidth();
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleRotate();
      } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setFullscreen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guide, numPages, currentPage, jumpToPage, handleZoomIn, handleZoomOut, handleFitWidth, handleRotate]);

  if (!guide) return null;

  const meta = getSpecialtyMeta(guide.specialty);
  const progressPct = loading ? loadProgress : formatPageProgress(currentPage, numPages);

  const handlePageSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = parsePageInput(pageInput, numPages, currentPage);
    jumpToPage(target);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-3 bg-slate-950/90"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-reader-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className={`bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden ${
          fullscreen
            ? 'rounded-none border-0 w-screen h-screen'
            : 'border sm:rounded-2xl w-full max-w-6xl h-screen sm:h-[92vh]'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-200">{meta.id}</span>
              <AiTierBadge tier={guide.aiTier} />
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDate(guide.createdTime)}</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">Harrison&apos;s &amp; latest guidelines</span>
            </div>
            <h2
              id="pdf-reader-title"
              className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
            >
              {guide.displayTitle}
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onTogglePin(guide.id)}
              aria-label={isPinned ? 'Remove from saved guides' : 'Save guide'}
              aria-pressed={isPinned}
              className={`p-1.5 sm:p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                isPinned ? 'text-amber-500' : 'text-slate-500 dark:text-slate-300'
              }`}
            >
              <Star className={`w-4 h-4 ${isPinned ? 'fill-amber-400' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close PDF reader"
              className="p-1.5 sm:p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Reading / loading progress line */}
        <div
          className="h-0.5 w-full bg-slate-200/80 dark:bg-slate-800 shrink-0 overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={loading ? 'Loading document' : 'Reading progress'}
        >
          <div
            className="h-full bg-gradient-to-r from-teal-500 to-cyan-500 transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Toolbar */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 px-2 sm:px-4 py-1.5 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 shrink-0 overflow-x-auto no-scrollbar text-xs">
          {/* Left: Thumbnails + Page Navigation */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowThumbnails((s) => !s)}
              disabled={!pdfDoc}
              aria-label={showThumbnails ? 'Hide page thumbnails' : 'Show page thumbnails'}
              aria-pressed={showThumbnails}
              className={`p-1.5 rounded-lg border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                showThumbnails
                  ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={!pdfDoc || currentPage <= 1}
                aria-label="Previous page"
                className="p-1.5 rounded-lg hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <form onSubmit={handlePageSubmit} className="inline-flex items-center gap-1">
                <label htmlFor="pdf-page-input" className="sr-only">
                  Page number
                </label>
                <input
                  id="pdf-page-input"
                  type="text"
                  inputMode="numeric"
                  value={numPages > 0 ? pageInput : ''}
                  placeholder="–"
                  disabled={!pdfDoc}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    if (numPages > 0) {
                      const next = parsePageInput(pageInput, numPages, currentPage);
                      setPageInput(String(next));
                      if (next !== currentPage) jumpToPage(next);
                    }
                  }}
                  className="w-10 px-1.5 py-1 text-center rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 tabular-nums disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  / {numPages > 0 ? numPages : '–'}
                </span>
              </form>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={!pdfDoc || currentPage >= numPages}
                aria-label="Next page"
                className="p-1.5 rounded-lg hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Center: Zoom Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={!pdfDoc || zoom <= READER_MIN_ZOOM}
              aria-label="Zoom out"
              className="p-1.5 rounded-lg hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleFitWidth}
              disabled={!pdfDoc}
              aria-label="Fit page width"
              title="Reset to fit width (0)"
              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer min-w-[54px] tabular-nums disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              disabled={!pdfDoc || zoom >= READER_MAX_ZOOM}
              aria-label="Zoom in"
              className="p-1.5 rounded-lg hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleFitWidth}
              disabled={!pdfDoc}
              aria-pressed={fitMode}
              className={`hidden sm:inline-flex px-2 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                fitMode
                  ? 'border-teal-500/70 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              Fit Width
            </button>
          </div>

          {/* Right: Rotate, Night Dim, Fullscreen */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleRotate}
              disabled={!pdfDoc}
              aria-label="Rotate pages 90 degrees"
              title="Rotate 90° (R)"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-40"
            >
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setDim((d) => !d)}
              aria-label={dim ? 'Disable night dim filter' : 'Enable night dim filter'}
              aria-pressed={dim}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition cursor-pointer whitespace-nowrap ${
                dim
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Night Dim</span>
            </button>

            <button
              type="button"
              onClick={() => setFullscreen((f) => !f)}
              aria-label={fullscreen ? 'Exit fullscreen reader' : 'Expand reader to fullscreen'}
              title={fullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              {fullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Reader Body */}
        <div className="relative flex-1 flex min-h-0 overflow-hidden bg-slate-200 dark:bg-slate-950">
          {/* Thumbnail Drawer */}
          {showThumbnails && pdfDoc && (
            <aside
              aria-label="Page thumbnails"
              className="w-36 sm:w-44 shrink-0 border-r border-slate-200/90 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 overflow-y-auto p-2 space-y-1.5 z-20 absolute sm:static inset-y-0 left-0 shadow-xl sm:shadow-none"
            >
              {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                <PdfThumbnail
                  key={pageNum}
                  pdf={pdfDoc}
                  pageNumber={pageNum}
                  active={pageNum === currentPage}
                  onSelect={handleThumbSelect}
                />
              ))}
            </aside>
          )}

          {/* Main PDF Scroll Viewport */}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            <div
              ref={viewportRef}
              data-reader-viewport
              className="w-full h-full overflow-auto px-2.5 sm:px-6 py-4 sm:py-6"
              style={{ overscrollBehavior: 'contain' }}
            >
              {loading && (
                <div className="h-full min-h-[260px] flex flex-col items-center justify-center p-6 text-center">
                  <Loader2
                    className="w-8 h-8 text-teal-600 dark:text-teal-400 animate-spin mb-3"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Loading guide in MedVault Reader…
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                    {guide.displayTitle}
                  </p>
                </div>
              )}

              {!loading && errorMsg && (
                <div className="h-full min-h-[260px] flex flex-col items-center justify-center p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center mb-3">
                    <AlertCircle className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    Could not display PDF
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-sm">
                    {errorMsg}
                  </p>
                  <button
                    type="button"
                    onClick={() => setReloadSeq((n) => n + 1)}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Retry
                  </button>
                </div>
              )}

              {!loading && !errorMsg && pdfDoc && (
                <div className="flex flex-col items-center gap-4 sm:gap-5 pb-4 min-w-max mx-auto">
                  {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                    <PdfPageItem
                      key={`${guide.id}-${pageNum}`}
                      pdf={pdfDoc}
                      pageNumber={pageNum}
                      visualScale={zoom}
                      renderScale={renderScale}
                      rotation={rotation}
                      inRenderWindow={isPageInRenderWindow(pageNum, currentPage, RENDER_WINDOW_RADIUS)}
                      retainCanvas={shouldRetainCanvas(pageNum, currentPage, RETAIN_CANVAS_RADIUS)}
                      baseWidth={baseSize.w}
                      baseHeight={baseSize.h}
                      registerPageEl={registerPageEl}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Single GPU-composited warm overlay for Night Dim (replaces expensive per-canvas CSS filters) */}
            {dim && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none bg-[#e8d2ad] dark:bg-[#d1b489] mix-blend-multiply z-10"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
