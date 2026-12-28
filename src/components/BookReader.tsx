import React, { useState, useEffect, useRef } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Type, Compass, Sparkles, Check, Maximize2, Minimize2, Pause, Play, AlertTriangle } from "lucide-react";
import { WebnovelProject, Chapter } from "../types";
import { computeCompleteness, type Completeness, type Gap, type Toc } from "../completeness.js";

type ReaderTheme = "parchment" | "sepia" | "paper" | "darkwood";
type LightTheme = Exclude<ReaderTheme, "darkwood">;

interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  measure: number; // max column width, in em of the text size
  continuous: number; // legacy (+3 / +5), only read once to migrate to `infinite`
  infinite: boolean; // following chapters keep being added below while reading, so Read Aloud reads them in a row
  version?: number;
}

const MIN_FONT_SIZE = 14;
const MAX_FONT_SIZE = 60;
// Same size as the original reader on phones: full-width text readable without zooming
const MOBILE_DEFAULT_FONT_SIZE = 36;
const SETTINGS_VERSION = 2;

const LINE_HEIGHTS = [
  { label: "Serré", value: 1.5 },
  { label: "Normal", value: 1.7 },
  { label: "Aéré", value: 1.9 },
];

const MEASURES = [
  { label: "Étroite", value: 28 },
  { label: "Normale", value: 34 },
  { label: "Large", value: 40 },
];

// Edge's Read Aloud cannot be told to open the next page: chaining chapters means putting them on the same page.
// In infinite reading the page always keeps this many chapters ahead of the one being read.
// Read Aloud does not scroll the page on Edge Android, so the page cannot follow the voice: it must already
// hold enough chapters for a long listen (5 ahead = 6 chapters in a row).
const INFINITE_AHEAD = 5;

const THEMES: { id: ReaderTheme; label: string; swatch: string }[] = [
  { id: "parchment", label: "Parchemin", swatch: "bg-[#fcf8f2]" },
  { id: "sepia", label: "Sépia", swatch: "bg-[#f4edd8]" },
  { id: "paper", label: "Papier", swatch: "bg-white" },
  { id: "darkwood", label: "Nuit", swatch: "bg-[#1d1916]" },
];

function loadReaderSettings(): ReaderSettings {
  const defaults: ReaderSettings = {
    fontSize: window.innerWidth < 1024 ? MOBILE_DEFAULT_FONT_SIZE : 21,
    lineHeight: 1.7,
    measure: 34,
    continuous: 0,
    infinite: false,
    version: SETTINGS_VERSION,
  };
  try {
    const stored = JSON.parse(localStorage.getItem("reader_settings") || "null");
    if (stored && typeof stored === "object") {
      // v1 used a 19 px default on phones, judged too small (zoom needed): drop that stored size once
      if (stored.version !== SETTINGS_VERSION) {
        if (window.innerWidth < 1024) delete stored.fontSize;
        stored.version = SETTINGS_VERSION;
      }
      // The former +3 / +5 options become infinite reading
      if (typeof stored.infinite !== "boolean") stored.infinite = stored.continuous > 0;
      return { ...defaults, ...stored };
    }
  } catch {
    // ignore corrupted settings
  }
  return defaults;
}

// French spacing rules applied at display time only (the stored translation is untouched):
// narrow no-break space before ; ! ? and no-break space before : and inside « »,
// so that punctuation never starts a new line on its own.
function frenchTypography(text: string): string {
  return text
    .replace(/[ \u00A0\u202F]+([!?;])/g, "\u202F$1")
    .replace(/[ \u00A0\u202F]+([:»])/g, "\u00A0$1")
    .replace(/«[ \u00A0\u202F]+/g, "«\u00A0")
    .replace(/^([—–]) /, "$1\u00A0");
}

// One chapter of the page. Memoized: scrolling (by hand or by Read Aloud) re-renders the reader on every
// scroll event, and without this every chapter already on the page would be rebuilt each time, a cost that
// grows with each chapter added in continuous reading.
interface ChapterSectionProps {
  chapter: Chapter;
  isFirst: boolean;
  lineHeight: number;
  onListenFromHere: (id: string) => void;
  // First paragraph shown (listening resumed mid-chapter): the paragraphs above are left out of the page
  fromPara: number;
  onShowChapterStart: () => void;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}

const ChapterSection = React.memo(function ChapterSection({ chapter: ch, isFirst, lineHeight, titleRef, onListenFromHere, fromPara, onShowChapterStart }: ChapterSectionProps) {
  const TitleTag = isFirst ? "h1" : "h2";
  return (
    <section
      data-chapter-id={ch.id}
      className={!isFirst ? "mt-16 pt-10 border-t-2 border-black/10 dark:border-white/10" : ""}
    >
      {/* Elegant Title Header inside the page */}
      <div className="text-center pb-6 lg:pb-8 border-b border-black/5 dark:border-white/5 mb-6 lg:mb-8">
        <div aria-hidden="true" className="text-[11px] font-sans font-bold tracking-widest text-amber-800 dark:text-amber-550 uppercase">
          CHAPITRE {ch.number}
        </div>
        <TitleTag
          ref={isFirst ? titleRef : undefined}
          tabIndex={isFirst ? -1 : undefined}
          className="font-serif font-bold text-xl sm:text-2xl mt-1 tracking-tight outline-none"
        >
          {ch.title}
        </TitleTag>
        {/* Read Aloud always starts at the top of the page: this removes the chapters above, so starting it again
            begins here. Its label is CSS-generated text, not a text node, so that the voice does not read it out. */}
        {!isFirst && (
          <button
            type="button"
            onClick={() => onListenFromHere(ch.id)}
            data-label="Écouter à partir d'ici"
            aria-label="Écouter à partir d'ici"
            className="listen-here mt-4 inline-flex items-center gap-2 min-h-16 lg:min-h-0 px-5 py-2 lg:px-3 lg:py-1.5 rounded-xl text-lg lg:text-xs font-sans font-bold bg-amber-700/10 text-amber-900 dark:text-amber-300 border border-amber-700/20 cursor-pointer active:scale-95"
          >
            <Play aria-hidden="true" className="w-6 h-6 lg:w-3.5 lg:h-3.5" />
          </button>
        )}
        {fromPara > 0 && (
          <button
            type="button"
            onClick={onShowChapterStart}
            data-label="Afficher le début du chapitre"
            aria-label="Afficher le début du chapitre"
            className="listen-here mt-4 inline-flex items-center gap-2 min-h-16 lg:min-h-0 px-5 py-2 lg:px-3 lg:py-1.5 rounded-xl text-lg lg:text-xs font-sans font-bold bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 cursor-pointer active:scale-95"
          />
        )}
      </div>

      {/* Plain Narrative text (Lora serif, exquisite spacing) */}
      <div
        style={{ lineHeight }}
        className="text-left lg:text-justify hyphens-auto select-text focus:outline-none font-serif selection:bg-amber-700/20 space-y-[0.85em]"
      >
        {ch.translatedText
          ? ch.translatedText.split(/\n+/).map((para, index) => {
              const trimmed = para.trim();
              if (!trimmed || index < fromPara) return null;
              return (
                <p
                  key={index}
                  data-para-index={index}
                  className="paragraph-item transition-all duration-200 hover:bg-amber-500/5 dark:hover:bg-amber-500/2 px-2 -mx-2 rounded-lg"
                >
                  {frenchTypography(trimmed)}
                </p>
              );
            })
          : null}
      </div>

      {/* Reaching this marker marks the chapter as read */}
      <div data-chapter-end={ch.id} aria-hidden="true" className="h-px" />
    </section>
  );
});

function completenessLabel(c: Completeness): string {
  const missing = c.gaps.reduce((sum, g) => sum + g.count, 0);
  switch (c.state) {
    case "complete":
      return "Complet : aucun chapitre officiel ne manque.";
    case "partial":
      return `Aucun trou jusqu'au chapitre officiel ${c.lastOfficial}, la suite n'est pas encore traduite.`;
    case "gaps":
      return missing > 1 ? `${missing} chapitres officiels manquent.` : "1 chapitre officiel manque.";
    default:
      return "Non vérifié : il manque peut-être des chapitres.";
  }
}

// Missing chapters, told where they are missing. Plain text inside the <article>, so Read Aloud says it too:
// someone listening with the screen locked must hear that the story skips ahead.
const GapNotice: React.FC<{ gap: Gap; toc: Toc }> = ({ gap, toc }) => {
  const [from, to] = gap.official;
  const url = gap.declared?.url || toc.url;
  return (
    <aside data-gap-notice className="my-10 p-5 lg:p-6 rounded-2xl border-2 border-amber-700/50 bg-amber-500/10 font-sans text-[0.8em] leading-snug space-y-3">
      <p className="font-bold">
        Attention, {gap.count > 1 ? `il manque ${gap.count} chapitres` : "il manque un chapitre"} ici.
      </p>
      <p>
        {from === to ? `Le chapitre officiel ${from} n'est pas` : `Les chapitres officiels ${from} à ${to} ne sont pas`} dans la liseuse
        {gap.before !== null ? ` : le chapitre ${gap.before} reprend l'histoire après ce trou.` : "."}
      </p>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-block underline font-bold py-2">
          Lire les chapitres manquants à la source officielle
        </a>
      )}
    </aside>
  );
};

interface BookReaderProps {
  toc: Toc | null | undefined; // undefined while loading
  projects: WebnovelProject[];
  selectedProjectId: string;
  onSelectProject: (id: string) => void;
  activeChapterId: string | null;
  setActiveChapterId: (id: string | null) => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  readChapterIds: string[];
  onToggleRead: (id: string) => void;
}

export default function BookReader({
  toc,
  projects,
  selectedProjectId,
  onSelectProject,
  activeChapterId,
  setActiveChapterId,
  isDarkMode,
  onToggleDarkMode,
  readChapterIds,
  onToggleRead,
}: BookReaderProps) {
  const [settings, setSettings] = useState<ReaderSettings>(loadReaderSettings);
  const [lightTheme, setLightTheme] = useState<LightTheme>(() => {
    const stored = localStorage.getItem("reader_theme");
    return stored === "sepia" || stored === "paper" ? stored : "parchment";
  });
  // The night theme follows the app-wide dark mode, so the two can never disagree
  const readerTheme: ReaderTheme = isDarkMode ? "darkwood" : lightTheme;
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [hudHidden, setHudHidden] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [visibleChapterId, setVisibleChapterId] = useState<string | null>(null);
  const [showChaptersMobile, setShowChaptersMobile] = useState<boolean>(false);
  const [isZenMode, setIsZenMode] = useState<boolean>(() => {
    return localStorage.getItem("reader_zen_mode") === "true";
  });
  // Infinite reading: chapters added after the opened one, and whether adding is paused
  const [extraChapters, setExtraChapters] = useState<number>(0);
  const [infinitePaused, setInfinitePaused] = useState<boolean>(false);
  const pageChapterCount = settings.infinite ? extraChapters : 0;
  const [showToast, setShowToast] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>("");
  const wakeLockRef = useRef<any>(null);
  const articleRef = useRef<HTMLElement>(null);
  const chapterListRef = useRef<HTMLDivElement>(null);
  const readChapterIdsRef = useRef<string[]>(readChapterIds);
  readChapterIdsRef.current = readChapterIds;

  useEffect(() => {
    localStorage.setItem("reader_settings", JSON.stringify(settings));
  }, [settings]);

  const updateSettings = (patch: Partial<ReaderSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const changeFontSize = (delta: number) => {
    setSettings((prev) => ({
      ...prev,
      fontSize: Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, prev.fontSize + delta)),
    }));
  };

  const chooseTheme = (theme: ReaderTheme) => {
    if (theme === "darkwood") {
      if (!isDarkMode) onToggleDarkMode();
      return;
    }
    setLightTheme(theme);
    localStorage.setItem("reader_theme", theme);
    if (isDarkMode) onToggleDarkMode();
  };

  // Sync zen mode state with HTML body class
  useEffect(() => {
    if (isZenMode) {
      document.body.classList.add("zen-mode-active");
    } else {
      document.body.classList.remove("zen-mode-active");
    }
    localStorage.setItem("reader_zen_mode", isZenMode ? "true" : "false");
    return () => {
      document.body.classList.remove("zen-mode-active");
    };
  }, [isZenMode]);

  // Screen Wake Lock to prevent screen sleep during reading
  useEffect(() => {
    let active = true;

    async function requestWakeLock() {
      if (!activeChapterId) {
        await releaseWakeLock();
        return;
      }

      if ("wakeLock" in navigator) {
        try {
          if (wakeLockRef.current) {
            return;
          }

          const sentinel = await (navigator as any).wakeLock.request("screen");
          
          sentinel.addEventListener("release", () => {
            wakeLockRef.current = null;
          });

          if (!active) {
            await sentinel.release();
            return;
          }

          wakeLockRef.current = sentinel;
        } catch (err) {
          console.warn("Screen Wake Lock failed to acquire:", err);
        }
      }
    }

    async function releaseWakeLock() {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch (err) {
          console.error("Error releasing Wake Lock:", err);
        }
        wakeLockRef.current = null;
      }
    }

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        requestWakeLock();
      } else {
        releaseWakeLock();
      }
    };

    const handleUserInteraction = () => {
      requestWakeLock();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    
    const interactionEvents = ["click", "touchstart", "scroll", "keydown"];
    interactionEvents.forEach(event => {
      document.addEventListener(event, handleUserInteraction, { passive: true });
    });

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      interactionEvents.forEach(event => {
        document.removeEventListener(event, handleUserInteraction);
      });
      releaseWakeLock();
    };
  }, [activeChapterId]);

  // Close mobile chapters view when active chapter changes
  useEffect(() => {
    if (activeChapterId) {
      setShowChaptersMobile(false);
    }
  }, [activeChapterId]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Bumped when a chapter is opened explicitly (list, buttons), so that opening the chapter already at the top
  // of the page still takes the reader back to it
  const [openNonce, setOpenNonce] = useState<number>(0);
  const startAtTopRef = useRef<boolean>(false);

  // Scroll back to top or restore reading position on chapter change
  useEffect(() => {
    if (activeChapterId) {
      // A chapter already read, opened again from the list or the buttons, starts at its top and not on its last
      // paragraph; resuming (reload, return to the app) keeps the saved paragraph
      const startAtTop = startAtTopRef.current;
      startAtTopRef.current = false;
      const savedParaIndex = startAtTop
        ? null
        : localStorage.getItem(`reader_progress_${selectedProjectId}_${activeChapterId}`);

      if (savedParaIndex !== null) {
        const index = parseInt(savedParaIndex, 10);
        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: "instant" });
        const focusTimeout = setTimeout(() => {
          const container = scrollContainerRef.current;
          const element = container?.querySelector(`section[data-chapter-id="${activeChapterId}"] [data-para-index="${index}"]`);
          if (element) {
            // Put the paragraph at 40 % of the screen height: the lowest one inside the band that records progress
            // (25-45 %), so each reload resumes on this very paragraph (centering it made the position drift back
            // a little at every reload)
            element.scrollIntoView({ behavior: "auto", block: "start" });
            const offset = Math.round(window.innerHeight * 0.4);
            if (container && container.scrollHeight > container.clientHeight + 1) container.scrollTop -= offset;
            else window.scrollBy({ top: -offset, behavior: "instant" });
            setToastMessage(`Lecture reprise au paragraphe ${index + 1}`);
            setShowToast(true);
          } else {
            if (container) container.scrollTop = 0;
            window.scrollTo({ top: 0, behavior: "instant" });
            titleRef.current?.focus();
          }
        }, 100);
        return () => clearTimeout(focusTimeout);
      } else {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        window.scrollTo({ top: 0, behavior: "instant" });
        const focusTimeout = setTimeout(() => {
          titleRef.current?.focus();
        }, 50);
        return () => clearTimeout(focusTimeout);
      }
    }
  }, [activeChapterId, selectedProjectId, openNonce]);

  // Auto-hide toast after 2.5 seconds
  useEffect(() => {
    if (showToast) {
      const timer = setTimeout(() => {
        setShowToast(false);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [showToast]);

  // Mark each chapter on the page as read once its end has actually been reached
  useEffect(() => {
    if (!activeChapterId || !articleRef.current) return;
    const article = articleRef.current;
    let observer: IntersectionObserver | null = null;
    // Wait for the scroll reset / position restore before watching the ends of the chapters
    const startTimer = setTimeout(() => {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const chapterId = (entry.target as HTMLElement).dataset.chapterEnd;
          if (chapterId && !readChapterIdsRef.current.includes(chapterId)) {
            onToggleRead(chapterId);
          }
          observer?.unobserve(entry.target);
        });
      });
      article.querySelectorAll("[data-chapter-end]").forEach((marker) => observer!.observe(marker));
    }, 600);
    return () => {
      clearTimeout(startTimer);
      observer?.disconnect();
    };
  }, [activeChapterId, pageChapterCount, onToggleRead]);

  // Reading progress within the chapter (window scroll on mobile, inner column on desktop)
  useEffect(() => {
    const update = () => {
      const el = articleRef.current;
      // On mobile the chapter list hides the text: every chapter then measures at the top of the screen, which
      // used to make the last chapter of the page "current", add the next ones, and so on to the end of the book
      if (!el || showChaptersMobile || el.getClientRects().length === 0) return;
      const rect = el.getBoundingClientRect();
      const scrollable = rect.height - window.innerHeight;
      const value = scrollable <= 0 ? 1 : Math.min(1, Math.max(0, -rect.top / scrollable));
      setProgress(value);
      // In continuous reading, the chapter being read is the last one whose start has passed the upper third
      let current: string | null = null;
      el.querySelectorAll<HTMLElement>("section[data-chapter-id]").forEach((section) => {
        if (current === null || section.getBoundingClientRect().top <= window.innerHeight / 3) {
          current = section.dataset.chapterId || null;
        }
      });
      setVisibleChapterId(current);
    };
    // At most once per frame: Read Aloud scrolls often, and each update measures every chapter of the page
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    // Next frame: closing the chapter list puts the reader back at its place only then
    schedule();
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, [activeChapterId, pageChapterCount, showChaptersMobile]);

  // Mobile toolbar: hide while scrolling down through the text, show again when scrolling up
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) < 8) return;
      setHudHidden(y > lastY && y > 120);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const activeProject = projects.find((p) => p.id === selectedProjectId) || projects[0];

  // Only translated chapters
  const availableChapters = activeProject?.chapters.filter((c) => c.status === "done") || [];

  // Sort chapters by number
  const sortedChapters = [...availableChapters].sort((a, b) => a.number - b.number);

  // Set default chapter if none selected or if selected chapter doesn't exist in project
  useEffect(() => {
    if (sortedChapters.length > 0) {
      if (!activeChapterId || !sortedChapters.some((c) => c.id === activeChapterId)) {
        setActiveChapterId(sortedChapters[0].id);
      }
    } else {
      setActiveChapterId(null);
    }
  }, [selectedProjectId, availableChapters.length]);

  const activeChapter = sortedChapters.find((c) => c.id === activeChapterId);

  // Pagination: the page shows the opened chapter, plus the following ones in continuous reading
  const currentIndex = sortedChapters.findIndex((c) => c.id === activeChapterId);
  // Chapters missing from the reader, by comparison with the official table of contents
  const completeness = React.useMemo(
    () => (activeProject && toc !== undefined ? computeCompleteness(activeProject.chapters, toc) : null),
    [activeProject, toc]
  );
  const gapBefore = (id: string) => completeness?.gaps.find((g) => g.before !== null && sortedChapters.find((c) => c.number === g.before)?.id === id);
  // Continuous reading stops at missing chapters: going past them must be a choice, even when listening
  const following = sortedChapters.slice(currentIndex + 1, currentIndex + 1 + pageChapterCount);
  const stopAt = following.findIndex((c) => gapBefore(c.id));
  const pageChapters = currentIndex >= 0 ? [sortedChapters[currentIndex], ...(stopAt >= 0 ? following.slice(0, stopAt) : following)] : [];
  const lastOnPage = pageChapters[pageChapters.length - 1];
  const afterPage = lastOnPage ? sortedChapters[sortedChapters.indexOf(lastOnPage) + 1] : undefined;
  const gapAtStart = pageChapters.length ? gapBefore(pageChapters[0].id) : undefined;
  const gapAtEnd = afterPage ? gapBefore(afterPage.id) : undefined;
  // The chapter being read right now (differs from the opened one once continuous reading moves on)
  const currentChapter = pageChapters.find((c) => c.id === visibleChapterId) || activeChapter;
  // Previous / next are counted from the chapter being read, not from the one the page was opened on
  // (in continuous reading, "previous" used to jump back to before the opened chapter and "next" past the whole page)
  const readingIndex = currentChapter ? sortedChapters.findIndex((c) => c.id === currentChapter.id) : -1;
  const prevChapter = readingIndex > 0 ? sortedChapters[readingIndex - 1] : null;
  const nextChapter = readingIndex >= 0 && readingIndex < sortedChapters.length - 1 ? sortedChapters[readingIndex + 1] : null;

  // Opening a chapter on purpose (list, buttons, keys): always takes the reader to it, even when it is the
  // chapter the page already starts with
  const openChapter = (id: string, resume = false) => {
    setListenStartStored(null);
    setPickedPara(null);
    startAtTopRef.current = !resume && readChapterIdsRef.current.includes(id);
    setShowChaptersMobile(false);
    setActiveChapterId(id);
    setOpenNonce((n) => n + 1);
  };

  // Infinite reading: opening a chapter (or switching the mode) starts again with a short page
  useEffect(() => {
    setExtraChapters(INFINITE_AHEAD);
  }, [activeChapterId, selectedProjectId, settings.infinite, openNonce]);

  // ...then, while not paused, keep INFINITE_AHEAD chapters below the one being read (Read Aloud scrolls too)
  const visibleIndexOnPage = Math.max(0, pageChapters.findIndex((c) => c.id === visibleChapterId));
  useEffect(() => {
    if (!settings.infinite || infinitePaused) return;
    const wanted = visibleIndexOnPage + INFINITE_AHEAD;
    if (wanted > extraChapters) setExtraChapters(wanted);
  }, [settings.infinite, infinitePaused, visibleIndexOnPage, extraChapters]);

  const toggleInfinitePause = () => {
    const next = !infinitePaused;
    setInfinitePaused(next);
    setToastMessage(next ? "Chapitres suivants en pause" : "Chapitres suivants relancés");
    setShowToast(true);
  };

  // When this tab last recorded the chapter being read (to spot a later reading in another tab or the installed app)
  const lastWriteRef = useRef<number>(0);
  const previousCurrentIdRef = useRef<string | null>(null);

  // Remember the chapter being read, so the next visit resumes here
  useEffect(() => {
    if (currentChapter && selectedProjectId) {
      localStorage.setItem("reader_last_project", selectedProjectId);
      localStorage.setItem(`reader_last_chapter_${selectedProjectId}`, currentChapter.id);
      const stamp = Date.now();
      localStorage.setItem(`reader_last_chapter_at_${selectedProjectId}`, String(stamp));
      lastWriteRef.current = stamp;
      // Keep the address in step too, so a reload resumes on the chapter being read
      // (also when scrolling back up to the opened chapter: the address used to keep the later one).
      // Not on the first run: the app has not read the chapter asked for in the address yet.
      const isFirstRun = previousCurrentIdRef.current === null;
      previousCurrentIdRef.current = currentChapter.id;
      if (!isFirstRun && window.location.hash) {
        const params = new URLSearchParams(window.location.hash.substring(1));
        if (params.get("chapter") !== currentChapter.id) {
          params.set("chapter", currentChapter.id);
          window.history.replaceState(null, "", `#${params.toString()}`);
        }
      }
    }
  }, [currentChapter?.id, selectedProjectId]);

  // Coming back to the reader after a break: if reading had moved on to a later chapter of the page,
  // reopen the page from that chapter: the chapters already read above it go away, so Read Aloud started again from the top of the page begins with the chapter in progress.
  // A reload already does this (the last chapter read is remembered); this covers a tab left open in the background.
  const currentChapterIdRef = useRef<string | null>(null);
  currentChapterIdRef.current = currentChapter?.id ?? null;
  const activeChapterIdRef = useRef<string | null>(activeChapterId);
  activeChapterIdRef.current = activeChapterId;
  const selectedProjectIdRef = useRef<string>(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const openChapterRef = useRef(openChapter);
  openChapterRef.current = openChapter;
  // Listening stopped mid-chapter: tapping a paragraph offers to start the page at that paragraph, since Read Aloud
  // always starts at the top of the page and does not scroll it (so the page cannot know where the voice stopped)
  const listenKey = `reader_listen_start_${selectedProjectId}`;
  const [listenStart, setListenStart] = useState<{ chapterId: string; index: number } | null>(null);
  // Read once the novel is known (the chapters load after the reader appears)
  useEffect(() => {
    try {
      setListenStart(JSON.parse(localStorage.getItem(listenKey) || "null"));
    } catch {
      setListenStart(null);
    }
  }, [listenKey]);
  const setListenStartStored = (value: { chapterId: string; index: number } | null) => {
    setListenStart(value);
    if (value) localStorage.setItem(listenKey, JSON.stringify(value));
    else localStorage.removeItem(listenKey);
  };
  const [pickedPara, setPickedPara] = useState<{ chapterId: string; index: number } | null>(null);
  const onArticleClick = (e: React.MouseEvent) => {
    if (window.getSelection()?.toString()) return; // selecting text, not picking a paragraph
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    const para = target.closest<HTMLElement>("p[data-para-index]");
    const chapterId = para?.closest<HTMLElement>("section[data-chapter-id]")?.dataset.chapterId;
    if (!para || !chapterId) return;
    const index = Number(para.dataset.paraIndex);
    setPickedPara((prev) => (prev && prev.chapterId === chapterId && prev.index === index ? null : { chapterId, index }));
  };
  // Mark the picked paragraph (directly on the page, so the memoized chapters are not rebuilt)
  useEffect(() => {
    if (!pickedPara) return;
    const el = articleRef.current?.querySelector(
      `section[data-chapter-id="${pickedPara.chapterId}"] [data-para-index="${pickedPara.index}"]`
    );
    el?.classList.add("para-picked");
    const timer = setTimeout(() => setPickedPara(null), 8000);
    return () => {
      el?.classList.remove("para-picked");
      clearTimeout(timer);
    };
  }, [pickedPara]);
  const listenFromPickedPara = () => {
    if (!pickedPara) return;
    const picked = pickedPara;
    openChapterRef.current(picked.chapterId);
    startAtTopRef.current = true;
    if (picked.index > 0) setListenStartStored(picked);
    setToastMessage("Relance la lecture à voix haute : elle commencera à ce paragraphe");
    setShowToast(true);
  };
  const showChapterStart = React.useCallback(() => {
    setListenStart(null);
    localStorage.removeItem(`reader_listen_start_${selectedProjectIdRef.current}`);
    startAtTopRef.current = true;
    setOpenNonce((n) => n + 1);
  }, []);

  // Stable for the memoized chapters: rebuilding them would replace the text Read Aloud is reading
  const listenFromHere = React.useCallback((id: string) => {
    openChapterRef.current(id);
    startAtTopRef.current = true; // the page starts with this chapter's title, where the voice will start
    setToastMessage("Relance la lecture à voix haute : elle commencera ici");
    setShowToast(true);
  }, []);

  // Leaving the reader (Traduction tab): hand the chapter being read back to the app, so coming back
  // reopens that chapter and not the one the continuous page was opened on, a few chapters earlier
  useEffect(() => {
    return () => {
      const readingId = currentChapterIdRef.current;
      if (readingId && readingId !== activeChapterIdRef.current) setActiveChapterId(readingId);
    };
  }, [setActiveChapterId]);
  useEffect(() => {
    const BREAK_MS = 60 * 1000;
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    const onVisibilityChange = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      const wasAwayLongEnough = hiddenAt !== null && Date.now() - hiddenAt >= BREAK_MS;
      hiddenAt = null;
      // Reading went on elsewhere (another tab, the installed app): this page is behind, jump to that chapter
      // instead of letting this old page write its older chapter back as the place to resume
      const projectId = selectedProjectIdRef.current;
      const elsewhereId = localStorage.getItem(`reader_last_chapter_${projectId}`);
      const elsewhereAt = Number(localStorage.getItem(`reader_last_chapter_at_${projectId}`) || 0);
      if (elsewhereId && elsewhereAt > lastWriteRef.current && elsewhereId !== currentChapterIdRef.current) {
        openChapterRef.current(elsewhereId, true);
        return;
      }
      const readingId = currentChapterIdRef.current;
      if (wasAwayLongEnough && readingId && readingId !== activeChapterIdRef.current) {
        setActiveChapterId(readingId);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [setActiveChapterId]);

  // Keep the current chapter visible in the chapter list (483 chapters is a long scroll)
  useEffect(() => {
    const list = chapterListRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>('[data-active-chapter="true"]');
    if (el) {
      list.scrollTop = el.offsetTop - list.clientHeight / 2 + el.clientHeight / 2;
    }
  }, [currentChapter?.id, showChaptersMobile, selectedProjectId, sortedChapters.length]);

  // Keyboard: ← / → for previous / next chapter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowSettings(false);
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (e.key === "ArrowLeft" && prevChapter) openChapter(prevChapter.id);
      if (e.key === "ArrowRight" && nextChapter) openChapter(nextChapter.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [prevChapter?.id, nextChapter?.id]);

  // Keep track of which paragraph is currently visible in the center area of the screen
  useEffect(() => {
    if (!activeChapterId || !scrollContainerRef.current || !activeChapter?.translatedText) return;

    const container = scrollContainerRef.current;
    const paragraphs = container.querySelectorAll(".paragraph-item");
    if (paragraphs.length === 0) return;

    const observerOptions = {
      root: null,
      rootMargin: "-25% 0px -55% 0px", // Focus area around upper middle
      threshold: 0.1,
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const indexAttr = entry.target.getAttribute("data-para-index");
          const chapterId = entry.target.closest<HTMLElement>("section[data-chapter-id]")?.dataset.chapterId;
          if (indexAttr !== null && chapterId) {
            const index = parseInt(indexAttr, 10);
            localStorage.setItem(`reader_progress_${selectedProjectId}_${chapterId}`, index.toString());
          }
        }
      });
    }, observerOptions);

    paragraphs.forEach((p) => observer.observe(p));

    return () => {
      observer.disconnect();
    };
  }, [activeChapterId, selectedProjectId, activeChapter?.translatedText, pageChapterCount]);

  const getThemeClass = () => {
    switch (readerTheme) {
      case "sepia":
        return "reader-sepia border-amber-900/10";
      case "paper":
        return "reader-paper border-slate-200";
      case "darkwood":
        return "reader-darkwood border-stone-800";
      case "parchment":
      default:
        return "reader-parchment border-amber-800/10";
    }
  };

  // On mobile the chapter list replaces the text: remember where the reader was to come back to it
  const mobileScrollYRef = useRef<number>(0);
  const openChaptersMobile = () => {
    mobileScrollYRef.current = window.scrollY;
    setShowSettings(false);
    setShowChaptersMobile(true);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const closeChaptersMobile = () => {
    setShowChaptersMobile(false);
    requestAnimationFrame(() => window.scrollTo({ top: mobileScrollYRef.current, behavior: "instant" }));
  };

  const segmentClass = (active: boolean) =>
    `flex-1 px-2 min-h-16 lg:min-h-0 py-2 rounded-xl lg:rounded-lg text-xl lg:text-xs font-bold transition cursor-pointer ${
      active
        ? "bg-amber-700 text-white shadow-sm"
        : "bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10"
    }`;

  // Reading settings popover, shared by the mobile and desktop toolbars
  const renderSettingsPanel = () => (
    <>
      <div className="fixed inset-0 z-40" onClick={() => setShowSettings(false)} />
      <div
        className="absolute right-2 lg:right-0 top-full mt-2 z-50 w-[24rem] lg:w-72 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-6rem)] overflow-y-auto lg:max-h-none lg:overflow-visible p-4 rounded-2xl border shadow-xl font-sans text-left flex flex-col gap-4 bg-white border-amber-100 text-stone-800 dark:bg-[#251e1a] dark:border-stone-700 dark:text-stone-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <div className="text-sm lg:text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">Taille du texte</div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => changeFontSize(-2)} className={segmentClass(false)} title="Diminuer la taille">A−</button>
            <span className="w-20 lg:w-14 text-center text-xl lg:text-xs font-mono font-bold">{settings.fontSize}px</span>
            <button type="button" onClick={() => changeFontSize(2)} className={segmentClass(false)} title="Augmenter la taille">A+</button>
          </div>
        </div>

        <div>
          <div className="text-sm lg:text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">Interligne</div>
          <div className="flex gap-1.5">
            {LINE_HEIGHTS.map((opt) => (
              <button key={opt.value} type="button" onClick={() => updateSettings({ lineHeight: opt.value })} className={segmentClass(settings.lineHeight === opt.value)}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-sm lg:text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">Lecture continue</div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => {
                // The page shrinks to one chapter: keep the one being read, not the one the page was opened on
                if (settings.infinite && currentChapter && currentChapter.id !== activeChapterId) openChapter(currentChapter.id, true);
                updateSettings({ infinite: false });
              }}
              className={segmentClass(!settings.infinite)}
            >
              Non
            </button>
            <button
              type="button"
              onClick={() => {
                updateSettings({ infinite: true });
                setInfinitePaused(false);
              }}
              className={segmentClass(settings.infinite)}
            >
              Infinie
            </button>
          </div>
          <p className="text-base lg:text-[10px] leading-snug opacity-60 mt-1.5">
            Ajoute les chapitres suivants à la suite tant que tu lis, pour que la lecture à voix haute les enchaîne. Le bouton pause de la barre arrête l'ajout.
          </p>
        </div>

        <div className="hidden lg:block">
          <div className="text-sm lg:text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">Largeur de colonne</div>
          <div className="flex gap-1.5">
            {MEASURES.map((opt) => (
              <button key={opt.value} type="button" onClick={() => updateSettings({ measure: opt.value })} className={segmentClass(settings.measure === opt.value)}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-sm lg:text-[10px] font-bold uppercase tracking-wider opacity-60 mb-1.5">Thème</div>
          <div className="flex justify-between gap-1">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => chooseTheme(t.id)}
                className="flex flex-col items-center gap-1 text-base lg:text-[10px] font-semibold cursor-pointer flex-1"
              >
                <span className={`w-14 h-14 lg:w-8 lg:h-8 rounded-full border border-stone-300 dark:border-stone-600 shadow-sm ${t.swatch} ${readerTheme === t.id ? "ring-2 ring-amber-600 ring-offset-2 ring-offset-white dark:ring-offset-[#251e1a]" : ""}`} />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {currentChapter && (
          <button
            type="button"
            onClick={() => onToggleRead(currentChapter.id)}
            className={`lg:hidden w-full min-h-16 py-2.5 rounded-xl border text-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              readChapterIds.includes(currentChapter.id)
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-400"
                : "bg-black/5 dark:bg-white/5 border-black/10 dark:border-white/10"
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            {readChapterIds.includes(currentChapter.id) ? "Chapitre lu (annuler)" : "Marquer comme lu"}
          </button>
        )}
      </div>
    </>
  );

  return (
    <div id="book-reader-container" className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-stretch">
      
      {/* LEFT COLUMN: NOVEL & CHAPTER PICKER */}
      <div aria-hidden="true" className={`${showChaptersMobile || !currentChapter ? "flex" : "hidden lg:flex"} lg:col-span-1 flex-col gap-4`}>
        
        {/* Project Selection in Book Mode */}
        <div className={`p-5 rounded-2xl border ${isDarkMode ? "bg-[#251e1a] border-stone-850 text-stone-200" : "bg-white border-amber-100 shadow-sm text-stone-900"} flex flex-col gap-3 transition-colors`}>
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-amber-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider font-sans">
              Sélectionner le Roman
            </h3>
          </div>
          
          <select
            value={selectedProjectId}
            onChange={(e) => {
              onSelectProject(e.target.value);
            }}
            className={`w-full border rounded-xl px-3 min-h-16 lg:min-h-0 py-2.5 text-xl lg:text-xs font-semibold outline-none cursor-pointer transition ${
              isDarkMode 
                ? "bg-[#1d1916] border-stone-800 text-stone-200 focus:border-amber-600" 
                : "bg-stone-50 border-amber-100 text-stone-800 focus:border-amber-700"
            }`}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {activeProject && (
            <div className={`text-[11px] leading-relaxed p-2.5 rounded-lg border ${isDarkMode ? "bg-[#1d1916]/50 border-stone-800 text-stone-400" : "bg-amber-50/50 border-amber-100/50 text-amber-900"}`}>
              <div className="font-bold font-sans">Résumé :</div>
              <p className="line-clamp-3 italic mt-0.5">{activeProject.description || "Pas de description"}</p>
            </div>
          )}
        </div>

        {/* Chapters list (translated only) */}
        <div className={`p-5 rounded-2xl border flex-1 flex flex-col gap-3 min-h-[350px] lg:min-h-[450px] transition-colors ${
          isDarkMode ? "bg-[#251e1a] border-stone-810 text-stone-200" : "bg-white border-amber-100 shadow-sm text-stone-900"
        }`}>
          <div className="flex items-center justify-between border-b pb-2.5 border-amber-100/40 dark:border-stone-800">
            <div className="flex flex-col">
              <span className="text-[10px] text-stone-400 dark:text-stone-500 font-bold uppercase tracking-wider">
                CHAPITRES DE LECTURE
              </span>
              <span className="text-xs font-bold text-amber-800 dark:text-amber-550">
                {sortedChapters.length} Traduit(s)
              </span>
            </div>
            {currentChapter && (
              <button
                type="button"
                onClick={closeChaptersMobile}
                className="lg:hidden min-h-16 px-4 py-2 rounded-xl bg-amber-700 text-white text-xl font-bold font-sans transition cursor-pointer hover:bg-amber-600 shadow-sm"
              >
                Reprendre Ch. {currentChapter.number}
              </button>
            )}
          </div>

          {completeness && sortedChapters.length > 0 && (
            <div data-completeness={completeness.state} className={`flex items-start gap-2 p-3 rounded-xl border text-base lg:text-[11px] leading-snug ${
              completeness.state === "complete"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-400"
                : "bg-amber-500/10 border-amber-600/40 text-amber-900 dark:text-amber-300"
            }`}>
              {completeness.state === "complete" ? <Check className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0 mt-0.5" /> : <AlertTriangle className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0 mt-0.5" />}
              <div>
                <div className="font-bold">{completenessLabel(completeness)}</div>
                {completeness.summaries.length > 0 && (
                  <div>{completeness.summaries.length > 1 ? `${completeness.summaries.length} passages remplacés` : "1 passage remplacé"} par un résumé (ch. {completeness.summaries.join(", ")}).</div>
                )}
                {toc?.checkedAt && completeness.state !== "unverified" && (
                  <div className="opacity-80">Comparé au sommaire officiel le {new Date(toc.checkedAt).toLocaleDateString("fr-FR", { timeZone: "UTC" })}.</div>
                )}
              </div>
            </div>
          )}

          <div ref={chapterListRef} className="relative flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-[65vh] lg:max-h-[500px]">
            {sortedChapters.length === 0 ? (
              <div className="text-center py-10 flex flex-col items-center gap-2 text-stone-400 dark:text-stone-500">
                <Compass className="w-8 h-8 opacity-40 animate-pulse" />
                <p className="text-xs">Aucun chapitre traduit.</p>
                <p className="text-[10px] px-4 max-w-xs leading-relaxed opacity-80">
                  Rendez-vous dans la section **Traduction** pour traduire un chapitre avec votre glossaire d'IA !
                </p>
              </div>
            ) : (
              sortedChapters.map((ch) => {
                const isActive = ch.id === currentChapter?.id;
                const gap = gapBefore(ch.id);
                return (
                  <React.Fragment key={ch.id}>
                  {gap && (
                    <div data-gap-row className="flex items-center gap-2 p-5 lg:p-3 rounded-xl border border-dashed border-amber-600/60 bg-amber-500/10 text-amber-900 dark:text-amber-300 text-base lg:text-xs font-bold">
                      <AlertTriangle className="w-5 h-5 lg:w-3.5 lg:h-3.5 shrink-0" />
                      <span>{gap.count > 1 ? `${gap.count} chapitres manquants ici` : "1 chapitre manquant ici"}</span>
                    </div>
                  )}
                  <button
                    data-active-chapter={isActive ? "true" : undefined}
                    onClick={() => openChapter(ch.id)}
                    className={`w-full text-left p-5 lg:p-3 rounded-xl border text-base lg:text-xs font-sans transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      isActive
                        ? "bg-amber-100/40 dark:bg-amber-900/20 border-amber-400 text-amber-900 dark:text-amber-400 font-bold shadow-sm"
                        : "bg-transparent border-transparent text-stone-600 dark:text-stone-400 hover:bg-stone-50 dark:hover:bg-[#1d1916] hover:text-stone-805"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs lg:text-[10px] opacity-70 tracking-wide font-medium">
                        <span>CHAPITRE {ch.number}</span>
                        {readChapterIds.includes(ch.id) && (
                          <span className="bg-emerald-500/15 text-emerald-800 dark:text-emerald-400 border border-emerald-500/20 text-[8px] font-sans font-extrabold px-1 py-0.2 rounded leading-none shadow-sm">
                            Lu
                          </span>
                        )}
                      </div>
                      <div className="truncate font-serif text-xl lg:text-[13px] mt-0.5">
                        {ch.title}
                      </div>
                    </div>
                    {isActive && (
                      <Check className="w-3.5 h-3.5 text-amber-700 dark:text-amber-500 flex-shrink-0" />
                    )}
                  </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>

      </div>
      
      {/* RIGHT COLUMN: CORE IMMERSIVE BOOK SHEET */}
      <div className={`${!showChaptersMobile && activeChapter ? "flex" : "hidden lg:flex"} lg:col-span-3 flex flex-col gap-4`}>
        
        {/* Book Sheet Container */}
        {activeChapter && currentChapter ? (
          <div className={`rounded-none lg:rounded-3xl border-0 lg:border shadow-none lg:shadow-md flex flex-col lg:overflow-hidden min-h-[550px] transition-all bg-stone-50 ${getThemeClass()}`}>
            
            {/* MOBILE MINIMALIST HUD */}
            <div aria-hidden="true" className={`flex lg:hidden sticky top-0 z-30 items-center justify-between gap-2 px-3 py-2 border-b border-black/5 dark:border-white/5 font-sans select-none transition-transform duration-200 ${getThemeClass()} ${hudHidden && !showSettings ? "-translate-y-full" : ""}`}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openChaptersMobile}
                  title="Chapitres"
                  className="h-16 px-4 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xl font-bold flex items-center gap-1.5 transition active:scale-95 cursor-pointer hover:bg-stone-200 dark:hover:bg-stone-700 shadow-sm"
                >
                  <BookOpen className="w-7 h-7 text-amber-700 dark:text-amber-550" />
                  {/* With the pause button there is no room left for the label */}
                  <span className={settings.infinite ? "hidden" : "max-[400px]:hidden"}>Chapitres</span>
                </button>
                
                <button
                  type="button"
                  onClick={() => setIsZenMode(!isZenMode)}
                  className={`h-16 w-16 rounded-xl border transition flex items-center justify-center cursor-pointer shadow-sm ${
                    isZenMode
                      ? "bg-amber-700 border-amber-600 text-white font-bold"
                      : "bg-stone-50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-205 dark:hover:bg-stone-700"
                  }`}
                  title={isZenMode ? "Quitter le mode lecture immersive" : "Activer le mode lecture immersive"}
                >
                  {isZenMode ? <Minimize2 className="w-7 h-7" /> : <Maximize2 className="w-7 h-7" />}
                </button>

                <button
                    type="button"
                    onClick={() => setShowSettings(!showSettings)}
                    className={`h-16 px-4 rounded-xl border transition flex items-center gap-1.5 cursor-pointer shadow-sm text-xl font-bold ${
                      showSettings
                        ? "bg-amber-700 border-amber-600 text-white"
                        : "bg-stone-50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300"
                    }`}
                    title="Réglages de lecture"
                  >
                    <Type className="w-7 h-7" />
                    <span>Aa</span>
                  </button>

                {settings.infinite && (
                  <button
                    type="button"
                    onClick={toggleInfinitePause}
                    className={`h-16 w-16 rounded-xl border transition flex items-center justify-center cursor-pointer shadow-sm ${
                      infinitePaused
                        ? "bg-amber-700 border-amber-600 text-white"
                        : "bg-stone-50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300"
                    }`}
                    title={infinitePaused ? "Reprendre l'ajout des chapitres suivants" : "Mettre en pause l'ajout des chapitres suivants"}
                  >
                    {infinitePaused ? <Play className="w-7 h-7" /> : <Pause className="w-7 h-7" />}
                  </button>
                )}
              </div>

              {/* The sticky toolbar is the positioning context of the panel */}
              {showSettings && renderSettingsPanel()}

              {/* Only the chapter number fits next to the big buttons */}
              <div className="text-right min-w-0 shrink text-lg font-bold opacity-70 whitespace-nowrap overflow-hidden text-ellipsis max-[400px]:hidden">
                Ch. {currentChapter.number}
              </div>
            </div>

            {/* DESKTOP FULL FEATURED HUD */}
            <div aria-hidden="true" className="hidden lg:flex flex-row items-center justify-between gap-3 px-6 py-4 border-b border-black/5 dark:border-white/5 bg-black/2">
              <div className="flex flex-col justify-center min-w-0">
                <div className="flex items-center gap-1.5 opacity-60 font-sans text-[10px] font-bold tracking-widest uppercase">
                  <span>Chapitre {currentChapter.number}</span>
                  <span>•</span>
                  <span className="truncate max-w-[120px]">{activeProject.name}</span>
                </div>
                <h2 className="font-bold text-sm md:text-base truncate max-w-sm font-serif tracking-tight">
                  {currentChapter.title}
                </h2>
              </div>

              {/* Adjusters HUD */}
              <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                
                {/* Lu / Non Lu Toggle Button */}
                <button
                  type="button"
                  onClick={() => onToggleRead(currentChapter.id)}
                  className={`px-3 py-1.5 rounded-xl border text-[11px] font-sans font-bold tracking-tight transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                    readChapterIds.includes(currentChapter.id)
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-400 font-extrabold"
                      : "bg-stone-100/50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                  }`}
                  title={readChapterIds.includes(currentChapter.id) ? "Marquer ce chapitre comme non lu" : "Marquer ce chapitre comme lu"}
                  id="btn-manual-toggle-read"
                >
                  <Check className={`w-3.5 h-3.5 ${readChapterIds.includes(currentChapter.id) ? "text-emerald-600 dark:text-emerald-400 font-bold" : "text-stone-400"}`} />
                  <span>{readChapterIds.includes(currentChapter.id) ? "Chapitre Lu" : "Marquer comme Lu"}</span>
                </button>

                {/* Copier le lien bookmarkable */}
                <button
                  type="button"
                  onClick={() => {
                    const hashObj = new URLSearchParams();
                    hashObj.set("tab", "lecture");
                    hashObj.set("project", selectedProjectId);
                    hashObj.set("chapter", currentChapter.id);
                    const directUrl = `${window.location.origin}${window.location.pathname}#${hashObj.toString()}`;
                    navigator.clipboard.writeText(directUrl);
                    alert("Lien direct copié ! Vous pouvez l'enregistrer dans vos favoris de navigateur.");
                  }}
                  className="px-3 py-1.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-100/50 dark:bg-stone-800 text-stone-600 dark:text-stone-300 text-[11px] font-sans font-bold hover:bg-stone-150 dark:hover:bg-stone-700 transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                  title="Copier le lien direct vers cette page spécifique pour l'enregistrer dans vos favoris"
                  id="btn-copy-bookmark-link"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-700 dark:text-amber-550" />
                  <span>Lien Favori</span>
                </button>

                {/* Reading settings (size, line height, width, theme) */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowSettings(!showSettings)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-sans font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                      showSettings
                        ? "bg-amber-700 border-amber-600 text-white"
                        : "bg-stone-100/50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-150 dark:hover:bg-stone-700"
                    }`}
                    title="Réglages de lecture : taille, interligne, largeur, thème"
                    id="btn-reader-settings"
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>Affichage</span>
                  </button>
                  {showSettings && renderSettingsPanel()}
                </div>

                {settings.infinite && (
                  <button
                    type="button"
                    onClick={toggleInfinitePause}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-sans font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm ${
                      infinitePaused
                        ? "bg-amber-700 border-amber-600 text-white"
                        : "bg-stone-100/50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-150 dark:hover:bg-stone-700"
                    }`}
                    title={infinitePaused ? "Reprendre l'ajout des chapitres suivants" : "Mettre en pause l'ajout des chapitres suivants"}
                  >
                    {infinitePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{infinitePaused ? "Reprendre" : "Pause"}</span>
                  </button>
                )}

                {/* Zen/Immersive Mode Toggle */}
                <button
                  type="button"
                  onClick={() => setIsZenMode(!isZenMode)}
                  className={`p-1.5 px-2.5 rounded-xl border transition flex items-center justify-center cursor-pointer shadow-sm ${
                    isZenMode
                      ? "bg-amber-700 border-amber-600 text-white font-bold"
                      : "bg-stone-100/50 dark:bg-stone-800 border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-150 dark:hover:bg-[#251e1a]"
                  }`}
                  title={isZenMode ? "Quitter la lecture immersive (Normal)" : "Passer en lecture immersive (Zen)"}
                  id="btn-toggle-zen-mode"
                >
                  {isZenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span className="text-[11px] font-sans font-bold ml-1 hidden sm:inline">{isZenMode ? "Normal" : "Zen"}</span>
                </button>

              </div>
            </div>

            {/* Book Body Column wrapper */}
            <div ref={scrollContainerRef} className="flex-1 lg:overflow-y-auto px-2 lg:px-16 pt-6 lg:pt-10 pb-16 flex flex-col min-h-0">
              <div
                className="mx-auto w-full flex-1 flex flex-col justify-between"
                style={{ fontSize: `${settings.fontSize}px`, maxWidth: `${settings.measure}em` }}
              >
                
                {/* Title and narrative text of every chapter on the page live in one <article>, so Read Aloud
                    reads them in a row; one <section> per chapter */}
                <article ref={articleRef} lang="fr" className="flex-1 flex flex-col" onClick={onArticleClick}>
                  {/* Not repeated when listening resumes in the middle of that chapter */}
                  {toc && gapAtStart && listenStart?.chapterId !== pageChapters[0].id && <GapNotice gap={gapAtStart} toc={toc} />}
                  {pageChapters.map((ch, chapterIndex) => (
                    <ChapterSection
                      key={ch.id}
                      chapter={ch}
                      isFirst={chapterIndex === 0}
                      lineHeight={settings.lineHeight}
                      titleRef={titleRef}
                      onListenFromHere={listenFromHere}
                      fromPara={chapterIndex === 0 && listenStart?.chapterId === ch.id ? listenStart.index : 0}
                      onShowChapterStart={showChapterStart}
                    />
                  ))}
                  {toc && gapAtEnd && <GapNotice gap={gapAtEnd} toc={toc} />}
                </article>

                {/* Bottom Paginated Navigation UI */}
                <div aria-hidden="true" className="flex items-center justify-between border-t border-black/5 dark:border-white/5 pt-10 mt-12 font-sans font-medium text-xs">
                  {prevChapter ? (
                    <button
                      type="button"
                      onClick={() => openChapter(prevChapter.id)}
                      className="flex items-center gap-1.5 min-h-16 lg:min-h-0 px-6 py-3 lg:px-4 lg:py-2 text-xl lg:text-xs bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 rounded-xl transition cursor-pointer active:scale-95 text-[#4a3525] dark:text-[#ded1be]"
                      id="btn-prev-page-bottom"
                    >
                      <ChevronLeft className="w-7 h-7 lg:w-4 lg:h-4" />
                      <span>Ch. {prevChapter.number}</span>
                    </button>
                  ) : (
                    <div />
                  )}

                  <span className="opacity-40 italic text-base lg:text-xs">
                    {readingIndex + 1}<sup>e</sup> sur {sortedChapters.length}
                  </span>

                  {nextChapter ? (
                    <button
                      type="button"
                      onClick={() => openChapter(nextChapter.id)}
                      className="flex items-center gap-1.5 min-h-16 lg:min-h-0 px-6 py-3 lg:px-4 lg:py-2 text-xl lg:text-xs bg-amber-700 text-white hover:bg-amber-600 rounded-xl transition cursor-pointer active:scale-95 font-bold shadow-sm"
                      id="btn-next-page-bottom"
                    >
                      <span>Ch. {nextChapter.number}</span>
                      <ChevronRight className="w-7 h-7 lg:w-4 lg:h-4" />
                    </button>
                  ) : (
                    <div />
                  )}
                </div>

              </div>
            </div>

          </div>
        ) : (
          /* Empty reading view placeholder */
          <div className={`rounded-3xl border border-dashed text-center flex flex-col items-center justify-center gap-4 py-24 px-6 min-h-[500px] ${
            isDarkMode ? "bg-[#251e1a]/40 border-stone-800 text-stone-500" : "bg-stone-50/50 border-amber-200 text-amber-900/60"
          }`}>
            <BookOpen className="w-14 h-14 opacity-20 text-amber-750 shrink-0" />
            <h3 className="font-bold font-serif text-base text-stone-800 dark:text-stone-300">
              Aucun Chapitre Prêt pour la Lecture
            </h3>
            <p className="text-xs max-w-sm leading-relaxed text-stone-500 font-sans">
              Pour lire une œuvre, vous devez d'abord charger ses chapitres et les traduire en français depuis le module **Traduction** enrichi par IA.
            </p>
          </div>
        )}

      </div>

      {/* Reading progress within the chapter */}
      {activeChapter && !showChaptersMobile && (
        <div aria-hidden="true" className="fixed top-0 left-0 right-0 h-[3px] z-50 pointer-events-none">
          <div
            className="h-full bg-amber-600 transition-[width] duration-150"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      )}

      {/* Picked paragraph: start listening there (label in CSS so Read Aloud never reads it) */}
      {pickedPara && !showChaptersMobile && (
        <div aria-hidden="true" className="fixed bottom-4 left-0 right-0 z-50 flex justify-center gap-2 px-3 font-sans">
          <button
            type="button"
            onClick={listenFromPickedPara}
            data-label="Écouter à partir de ce paragraphe"
            className="listen-here flex items-center gap-2 min-h-16 lg:min-h-0 px-5 py-3 lg:py-2 rounded-2xl text-lg lg:text-sm font-bold bg-amber-700 text-white shadow-xl cursor-pointer active:scale-95"
          >
            <Play className="w-6 h-6 lg:w-4 lg:h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPickedPara(null)}
            data-label="✕"
            className="listen-here min-h-16 min-w-16 lg:min-h-0 lg:min-w-0 px-4 rounded-2xl text-lg lg:text-sm font-bold bg-stone-800 text-white shadow-xl cursor-pointer"
          />
        </div>
      )}

      {/* Toast de restauration de lecture */}
      {showToast && (
        <div aria-hidden="true" className="fixed bottom-6 right-6 z-50 bg-amber-800 text-amber-50 dark:bg-stone-800 dark:text-stone-100 px-4 py-3 rounded-2xl shadow-xl border border-amber-600/20 dark:border-stone-700 flex items-center gap-2 animate-fadeIn transition-all duration-300 pointer-events-none select-none max-w-sm font-sans text-xs font-bold leading-none">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

    </div>
  );
}
