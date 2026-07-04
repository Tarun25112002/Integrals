import {
  useState,
  useContext,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  lazy,
  Suspense,
} from "react";
import { AppContext } from "../../context/AppContext";
import { useParams } from "react-router-dom";
import humanizeDuration from "humanize-duration";
import DOMPurify from "dompurify";
import axios from "axios";
import { toast } from "react-toastify";
import Footer from "../../components/student/Footer";
import InteractiveRating from "../../components/student/InteractiveRating";
import CustomVideoPlayer from "../../components/student/CustomVideoPlayer";

const VideoChatbot = lazy(() =>
  import("../../components/student/VideoChatbot")
);
const NotesPanel = lazy(() => import("../../components/student/NotesPanel"));
const TestPanel = lazy(() => import("../../components/student/TestPanel"));

const PanelSpinner = ({ color = "indigo" }) => (
  <div className="h-full w-full bg-white flex items-center justify-center">
    <div
      className={`animate-spin rounded-full h-8 w-8 border-b-2 border-${color}-600`}
    />
  </div>
);

const Player = () => {
  const { courseId } = useParams();
  const [courseData, setCourseData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [playerData, setPlayerData] = useState(null);
  const [expandedChapters, setExpandedChapters] = useState(new Set([0]));

  // Progress + feedback are loaded from and saved to the backend
  const [completedLectures, setCompletedLectures] = useState(new Set());
  const [userRating, setUserRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [reviewText, setReviewText] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviews, setReviews] = useState([]);

  // Right rail: AI assistant is always mounted; "contents" is the second tab.
  const [rightTab, setRightTab] = useState("ai"); // "ai" | "contents"
  // Bottom AI workspace panels can be collapsed to a slim header bar.
  const [testOpen, setTestOpen] = useState(true);
  const [notesOpen, setNotesOpen] = useState(true);
  const [currentLecture, setCurrentLecture] = useState(null);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Normalized handle to the custom player (getCurrentTime / seekTo / getDuration),
  // populated via the player's onReady callback.
  const playerApiRef = useRef(null);

  const {
    enrolledCourses,
    calculateChapterTime,
    backendUrl,
    getToken,
    userData,
  } = useContext(AppContext);

  const extractYouTubeId = (url) => {
    if (!url || typeof url !== "string") return null;
    try {
      const u = new URL(url);
      const host = u.hostname.replace("www.", "");
      if (host === "youtu.be") {
        const id = u.pathname.split("/")[1];
        return id || null;
      }
      if (host === "youtube.com" || host === "m.youtube.com") {
        if (u.pathname === "/watch") {
          return u.searchParams.get("v");
        }
        const shorts = u.pathname.match(/^\/shorts\/([^/?]+)/);
        if (shorts) return shorts[1];
        const embed = u.pathname.match(/^\/embed\/([^/?]+)/);
        if (embed) return embed[1];
      }
      if (host.endsWith("youtube-nocookie.com")) {
        const embed = u.pathname.match(/^\/embed\/([^/?]+)/);
        if (embed) return embed[1];
      }
    } catch {
      if (/^[a-zA-Z0-9_-]{11}$/.test(url)) return url;
    }
    return null;
  };

  const getPlayerDataFromUrl = (url) => {
    const id = extractYouTubeId(url);
    if (id) return { playerType: "youtube", videoId: id };
    if (
      typeof url === "string" &&
      (url.endsWith(".mp4") || url.includes("cloudinary"))
    ) {
      return { playerType: "video", src: url };
    }
    return null;
  };

  const totalLectures = useMemo(
    () =>
      courseData?.courseContent?.reduce(
        (total, chapter) => total + (chapter.chapterContent?.length || 0),
        0
      ) || 0,
    [courseData]
  );

  const progress = useMemo(
    () =>
      totalLectures > 0
        ? Math.round((completedLectures.size / totalLectures) * 100)
        : 0,
    [totalLectures, completedLectures.size]
  );

  // Resolve course from enrolled courses
  useEffect(() => {
    if (!enrolledCourses || enrolledCourses.length === 0) {
      if (userData) setIsLoading(false);
      return;
    }
    const foundCourse = enrolledCourses.find(
      (course) => course._id === courseId
    );
    if (foundCourse) {
      setCourseData(foundCourse);
      const firstChapter = foundCourse.courseContent?.[0];
      const firstLecture = firstChapter?.chapterContent?.[0];
      if (firstLecture?.lectureUrl) {
        const pd = getPlayerDataFromUrl(firstLecture.lectureUrl);
        if (pd) setPlayerData(pd);
        setCurrentLecture({
          lectureId: firstLecture.lectureId ?? "0-0",
          lectureTitle: firstLecture.lectureTitle,
          chapterTitle: firstChapter.chapterTitle,
        });
      }
    }
    setIsLoading(false);
  }, [enrolledCourses, courseId, userData]);

  // Load saved progress from the backend
  useEffect(() => {
    const loadProgress = async () => {
      try {
        const token = await getToken();
        const { data } = await axios.post(
          `${backendUrl}/api/user/get-course-progress`,
          { courseId },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (data.success && Array.isArray(data.data?.lecturesCompleted)) {
          setCompletedLectures(new Set(data.data.lecturesCompleted));
        }
      } catch {
        // keep local state empty; user can still watch
      }
    };
    if (courseId) loadProgress();
  }, [backendUrl, courseId, getToken]);

  // Load reviews and the user's existing rating
  const loadReviews = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/course/${courseId}/reviews`
      );
      if (data.success) setReviews(data.reviews);
    } catch {
      // reviews are non-critical
    }
  }, [backendUrl, courseId]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  useEffect(() => {
    if (courseData && userData) {
      const existing = (courseData.courseRatings || []).find(
        (r) => r.userId === userData._id
      );
      if (existing) setUserRating(existing.rating);
    }
  }, [courseData, userData]);

  const markLectureComplete = useCallback(
    async (lectureId) => {
      if (!lectureId || completedLectures.has(lectureId)) return;
      // Optimistic update, rolled back on failure
      setCompletedLectures((prev) => new Set(prev).add(lectureId));
      try {
        const token = await getToken();
        const { data } = await axios.post(
          `${backendUrl}/api/user/update-course-progress`,
          { courseId, lectureId },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!data.success) throw new Error(data.message);
      } catch (error) {
        setCompletedLectures((prev) => {
          const next = new Set(prev);
          next.delete(lectureId);
          return next;
        });
        toast.error(
          error.response?.data?.message || "Could not save your progress"
        );
      }
    },
    [backendUrl, courseId, getToken, completedLectures]
  );

  // --- Resume playback where the user left off (per lecture, in localStorage) ---
  const resumeKey = useCallback(
    (lectureId) => `integrals:resume:${courseId}:${lectureId}`,
    [courseId],
  );

  const getResumeTime = useCallback(
    (lectureId) => {
      if (!lectureId) return 0;
      const v = Number(localStorage.getItem(resumeKey(lectureId)));
      return Number.isFinite(v) && v > 0 ? v : 0;
    },
    [resumeKey],
  );

  const saveResumeTime = useCallback(
    (lectureId, seconds) => {
      if (!lectureId || !Number.isFinite(seconds) || seconds <= 0) return;
      localStorage.setItem(resumeKey(lectureId), String(Math.floor(seconds)));
    },
    [resumeKey],
  );

  const clearResumeTime = useCallback(
    (lectureId) => {
      if (lectureId) localStorage.removeItem(resumeKey(lectureId));
    },
    [resumeKey],
  );

  const readCurrentTime = useCallback(() => {
    try {
      return playerApiRef.current?.getCurrentTime?.() ?? 0;
    } catch {
      return 0;
    }
  }, []);

  // Persist the current position periodically while a lecture is open.
  useEffect(() => {
    const lectureId = currentLecture?.lectureId;
    if (!lectureId) return;
    const id = setInterval(() => {
      saveResumeTime(lectureId, readCurrentTime());
    }, 5000);
    return () => {
      // Capture the latest position on unmount / lecture change too
      saveResumeTime(lectureId, readCurrentTime());
      clearInterval(id);
    };
  }, [currentLecture?.lectureId, saveResumeTime, readCurrentTime]);

  const handleLectureComplete = useCallback(
    (lectureId) => {
      if (!lectureId) return;
      clearResumeTime(lectureId); // finished -> next visit starts from the top
      markLectureComplete(lectureId);
    },
    [clearResumeTime, markLectureComplete],
  );

  const submitFeedback = async () => {
    if (userRating < 1) {
      return toast.warn("Pick a star rating first");
    }
    if (submittingReview) return;
    setSubmittingReview(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        `${backendUrl}/api/user/add-rating`,
        { courseId, rating: userRating, review: reviewText.trim() },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        toast.success("Thanks for your feedback!");
        setReviewText("");
        loadReviews();
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      toast.error(
        error.response?.data?.message || "Could not submit your review"
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const toggleChapter = useCallback((chapterIndex) => {
    setExpandedChapters((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(chapterIndex)) {
        newSet.delete(chapterIndex);
      } else {
        newSet.add(chapterIndex);
      }
      return newSet;
    });
  }, []);

  const selectLecture = useCallback(
    (lecture, chapter, lectureKey) => {
      const pd = getPlayerDataFromUrl(lecture.lectureUrl);
      if (!pd) {
        toast.error("This lecture's video is unavailable");
        return;
      }
      setPlayerData(pd);
      setCurrentLecture({
        lectureId: lectureKey,
        lectureTitle: lecture.lectureTitle,
        chapterTitle: chapter.chapterTitle,
      });
    },
    []
  );

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-screen bg-slate-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!courseData) {
    return (
      <div className="flex flex-col justify-center items-center h-screen gap-4 px-6 text-center bg-slate-50">
        <p className="text-xl font-semibold text-slate-800">
          You are not enrolled in this course
        </p>
        <p className="text-slate-500">
          Enroll in the course to unlock its lectures, AI tutor and notes.
        </p>
        <a
          href={`/course/${courseId}`}
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2.5 rounded-lg font-semibold transition-colors"
        >
          View course
        </a>
      </div>
    );
  }

  const activeLectureTitle =
    currentLecture?.lectureTitle || courseData?.courseTitle || "Video Lecture";

  // --- Course content list (used inside the right-rail "Contents" tab) ---
  const contentsList = (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-slate-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
            {completedLectures.size} / {totalLectures} lectures
          </span>
          <span className="text-xs font-bold text-indigo-600">{progress}%</span>
        </div>
        <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
          <div
            className="bg-gradient-to-r from-indigo-600 to-violet-500 h-1.5 rounded-full transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
        {courseData.courseContent?.map((chapter, index) => (
          <div key={index}>
            <button
              onClick={() => toggleChapter(index)}
              className="w-full flex items-center gap-3 p-3.5 hover:bg-slate-50 transition-colors group cursor-pointer"
            >
              <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-indigo-50 group-hover:bg-indigo-100 flex items-center justify-center transition-colors">
                <span className="text-xs font-bold text-indigo-600">
                  {index + 1}
                </span>
              </div>
              <div className="flex-1 text-left min-w-0">
                <h3 className="font-semibold text-slate-800 text-sm truncate group-hover:text-indigo-700 transition-colors">
                  {chapter.chapterTitle}
                </h3>
                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                  <span>{chapter.chapterContent?.length || 0} lectures</span>
                  <span>•</span>
                  <span>{calculateChapterTime(chapter)}</span>
                </div>
              </div>
              <svg
                className={`flex-shrink-0 w-4 h-4 text-slate-400 transition-transform duration-200 ${
                  expandedChapters.has(index) ? "rotate-180" : "rotate-0"
                }`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>

            {expandedChapters.has(index) && (
              <div className="bg-slate-50/60">
                {chapter.chapterContent?.map((lecture, i) => {
                  const lectureKey = lecture.lectureId ?? `${index}-${i}`;
                  const isCompleted = completedLectures.has(lectureKey);
                  const lecturePd = getPlayerDataFromUrl(lecture.lectureUrl);
                  const isActive =
                    !!playerData &&
                    !!lecturePd &&
                    lecturePd.playerType === playerData.playerType &&
                    (lecturePd.playerType === "youtube"
                      ? lecturePd.videoId === playerData.videoId
                      : lecturePd.src === playerData.src);

                  return (
                    <div
                      key={lectureKey}
                      onClick={() => selectLecture(lecture, chapter, lectureKey)}
                      className={`group flex items-start gap-2.5 py-2.5 pl-5 pr-3 cursor-pointer transition-colors border-l-[3px] ${
                        isActive
                          ? "bg-indigo-50/70 border-indigo-500"
                          : "border-transparent hover:bg-white"
                      }`}
                    >
                      <div className="flex-shrink-0 mt-0.5">
                        {isCompleted ? (
                          <div className="w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center">
                            <svg
                              className="w-3 h-3 text-white"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={3}
                                d="M5 13l4 4L19 7"
                              />
                            </svg>
                          </div>
                        ) : isActive ? (
                          <div className="w-5 h-5 bg-indigo-600 rounded-full flex items-center justify-center">
                            <svg
                              className="w-2.5 h-2.5 text-white"
                              fill="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </div>
                        ) : (
                          <div className="w-5 h-5 border-2 border-slate-300 rounded-full flex items-center justify-center group-hover:border-indigo-400 transition-colors">
                            <svg
                              className="w-2.5 h-2.5 text-slate-300 group-hover:text-indigo-500 transition-colors"
                              fill="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-[13px] font-medium leading-snug ${
                            isActive ? "text-indigo-700" : "text-slate-700"
                          }`}
                        >
                          {lecture.lectureTitle}
                        </p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <span className="text-[11px] text-slate-400">
                            {humanizeDuration(
                              lecture.lectureDuration * 60 * 1000,
                              { units: ["h", "m"], round: true }
                            )}
                          </span>
                          {lecture.isPreviewFree && (
                            <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full font-medium">
                              Free
                            </span>
                          )}
                        </div>
                      </div>
                      {!isCompleted && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            markLectureComplete(lectureKey);
                          }}
                          title="Mark as complete"
                          className="flex-shrink-0 mt-0.5 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <div className="w-4 h-4 rounded border-2 border-slate-300 hover:border-emerald-500 hover:bg-emerald-50 transition-colors" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <div className="min-h-screen bg-slate-50 pt-16">
        <div className="mx-auto max-w-[1600px] px-4 xl:px-6 py-5 xl:py-6">
          {/* Lecture header */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-indigo-600 uppercase tracking-wide truncate">
                {currentLecture?.chapterTitle || courseData.courseTitle}
              </p>
              <h1 className="text-xl xl:text-2xl font-bold text-slate-900 mt-1 truncate">
                {currentLecture?.lectureTitle || courseData.courseTitle}
              </h1>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2 shadow-sm">
                <div className="w-24 bg-slate-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-indigo-600 to-violet-500 h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <span className="text-xs font-bold text-slate-700">
                  {progress}%
                </span>
              </div>
            </div>
          </div>

          {/* Main workspace grid */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-6 items-start">
            {/* ---------- LEFT: video + AI workspace ---------- */}
            <div className="flex flex-col gap-6 min-w-0">
              {/* Custom, fully-branded video player (no YouTube chrome) */}
              <div className="rounded-2xl overflow-hidden bg-black shadow-xl ring-1 ring-slate-900/10">
                <CustomVideoPlayer
                  key={
                    playerData?.playerType === "youtube"
                      ? playerData.videoId
                      : playerData?.src || "empty"
                  }
                  playerData={playerData}
                  title={activeLectureTitle}
                  startTime={
                    currentLecture
                      ? getResumeTime(currentLecture.lectureId)
                      : 0
                  }
                  playbackRate={playbackRate}
                  onPlaybackRateChange={setPlaybackRate}
                  onReady={(api) => {
                    playerApiRef.current = api;
                  }}
                  onEnded={() =>
                    currentLecture &&
                    handleLectureComplete(currentLecture.lectureId)
                  }
                />
              </div>

              {/* AI workspace: Test + Notes side by side */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    <svg
                      className="w-3.5 h-3.5 text-indigo-500"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 10V3L4 14h7v7l9-11h-7z"
                      />
                    </svg>
                    AI study tools
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                  {/* AI Test */}
                  {testOpen ? (
                    <div className="h-[560px] rounded-2xl overflow-hidden shadow-sm ring-1 ring-slate-200">
                      <Suspense fallback={<PanelSpinner color="violet" />}>
                        <TestPanel
                          courseId={courseId}
                          lectureId={currentLecture?.lectureId ?? "default"}
                          lectureTitle={activeLectureTitle}
                          onClose={() => setTestOpen(false)}
                        />
                      </Suspense>
                    </div>
                  ) : (
                    <button
                      onClick={() => setTestOpen(true)}
                      className="w-full flex items-center justify-between px-4 py-4 rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm hover:ring-violet-300 hover:shadow-md transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center">
                          <svg
                            className="w-5 h-5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                            />
                          </svg>
                        </span>
                        <div className="text-left">
                          <p className="text-sm font-semibold text-slate-800">
                            AI Test
                          </p>
                          <p className="text-xs text-slate-400">
                            Quiz yourself on this lecture
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-violet-600">
                        Open →
                      </span>
                    </button>
                  )}

                  {/* Notes Generator */}
                  {notesOpen ? (
                    <div className="h-[560px] rounded-2xl overflow-hidden shadow-sm ring-1 ring-slate-200">
                      <Suspense fallback={<PanelSpinner color="emerald" />}>
                        <NotesPanel
                          courseId={courseId}
                          lectureId={currentLecture?.lectureId ?? "default"}
                          lectureTitle={activeLectureTitle}
                          onClose={() => setNotesOpen(false)}
                        />
                      </Suspense>
                    </div>
                  ) : (
                    <button
                      onClick={() => setNotesOpen(true)}
                      className="w-full flex items-center justify-between px-4 py-4 rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm hover:ring-emerald-300 hover:shadow-md transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                          <svg
                            className="w-5 h-5"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                            />
                          </svg>
                        </span>
                        <div className="text-left">
                          <p className="text-sm font-semibold text-slate-800">
                            Notes Generator
                          </p>
                          <p className="text-xs text-slate-400">
                            Structured study notes
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-emerald-600">
                        Open →
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Course Details Card */}
              <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200 overflow-hidden">
                <div className="p-6 border-b border-slate-100">
                  <h2 className="text-xl font-bold text-slate-900 mb-4">
                    {courseData.courseTitle}
                  </h2>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {[
                      { label: "Total Lectures", value: totalLectures },
                      {
                        label: "Chapters",
                        value: courseData.courseContent?.length || 0,
                      },
                      { label: "Completed", value: completedLectures.size },
                      {
                        label: "Progress",
                        value: `${progress}%`,
                        accent: true,
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="bg-slate-50 rounded-xl p-3 border border-slate-100"
                      >
                        <span className="text-[11px] font-medium text-slate-500 block mb-1">
                          {stat.label}
                        </span>
                        <p
                          className={`text-lg font-bold ${
                            stat.accent ? "text-indigo-600" : "text-slate-900"
                          }`}
                        >
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-6">
                  <h3 className="text-base font-bold text-slate-800 mb-4">
                    About this course
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-slate-600 leading-relaxed [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-3 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-slate-800 [&_h3]:mt-4 [&_h3]:mb-2 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-3 [&_li]:mt-1 [&_strong]:text-slate-800"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(courseData.courseDescription),
                    }}
                  />
                </div>

                {courseData.educator && (
                  <div className="px-6 pb-6">
                    <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
                      <h4 className="text-sm font-bold text-slate-800 mb-1">
                        Instructor
                      </h4>
                      <p className="text-slate-700 font-medium">
                        {typeof courseData.educator === "object"
                          ? courseData.educator.name
                          : "Instructor"}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Rating and Reviews */}
              <div className="bg-white rounded-2xl shadow-sm ring-1 ring-slate-200 overflow-hidden">
                <div className="p-6 border-b border-slate-100">
                  <h3 className="text-lg font-bold text-slate-800 mb-1">
                    Rate this course
                  </h3>
                  <p className="text-sm text-slate-500 mb-4">
                    Your rating and review are visible to other learners.
                  </p>

                  <InteractiveRating
                    userRating={userRating}
                    setUserRating={setUserRating}
                    hoveredRating={hoveredRating}
                    setHoveredRating={setHoveredRating}
                  />

                  <textarea
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    maxLength={1000}
                    placeholder="What did you think of this course? (optional)"
                    className="w-full mt-3 p-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none bg-white"
                    rows="3"
                  />
                  <div className="flex justify-end mt-3">
                    <button
                      onClick={submitFeedback}
                      disabled={submittingReview}
                      className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 rounded-lg transition-colors cursor-pointer"
                    >
                      {submittingReview ? "Saving..." : "Submit feedback"}
                    </button>
                  </div>
                </div>

                <div className="p-6">
                  <h4 className="text-base font-bold text-slate-800 mb-4">
                    Student reviews ({reviews.length})
                  </h4>
                  <div className="space-y-4">
                    {reviews.length === 0 ? (
                      <div className="text-center py-8 text-slate-500">
                        <p className="text-sm">
                          No reviews yet. Finish a few lectures and be the first
                          to review this course.
                        </p>
                      </div>
                    ) : (
                      reviews.map((review) => (
                        <div
                          key={review._id}
                          className="bg-slate-50 border border-slate-100 rounded-xl p-4"
                        >
                          <div className="flex items-center gap-3 mb-2">
                            {review.user.imageUrl ? (
                              <img
                                src={review.user.imageUrl}
                                alt={review.user.name}
                                className="w-8 h-8 rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-8 h-8 bg-indigo-100 rounded-full flex items-center justify-center">
                                <span className="text-sm font-bold text-indigo-700">
                                  {review.user.name.charAt(0)}
                                </span>
                              </div>
                            )}
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-slate-800">
                                {review.user.name}
                              </p>
                              <p className="text-xs text-slate-500">
                                {new Date(
                                  review.createdAt
                                ).toLocaleDateString()}
                              </p>
                            </div>
                            <div className="flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <svg
                                  key={star}
                                  className={`w-4 h-4 ${
                                    star <= review.rating
                                      ? "text-amber-400"
                                      : "text-slate-300"
                                  }`}
                                  fill="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                                </svg>
                              ))}
                            </div>
                          </div>
                          {review.comment && (
                            <p className="text-slate-700 text-sm">
                              {review.comment}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* ---------- RIGHT: Ask AI + Contents (sticky) ---------- */}
            <div className="min-w-0">
              <div className="xl:sticky xl:top-20">
                <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 overflow-hidden flex flex-col h-[calc(100vh-120px)] min-h-[560px]">
                  {/* Tab switcher */}
                  <div className="flex gap-1 p-1.5 bg-slate-50 border-b border-slate-100">
                    <button
                      onClick={() => setRightTab("ai")}
                      className={`flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold py-2 rounded-xl transition-colors cursor-pointer ${
                        rightTab === "ai"
                          ? "bg-white text-indigo-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                        />
                      </svg>
                      Ask AI
                    </button>
                    <button
                      onClick={() => setRightTab("contents")}
                      className={`flex-1 flex items-center justify-center gap-1.5 text-sm font-semibold py-2 rounded-xl transition-colors cursor-pointer ${
                        rightTab === "contents"
                          ? "bg-white text-indigo-600 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M4 6h16M4 12h16M4 18h16"
                        />
                      </svg>
                      Contents
                    </button>
                  </div>

                  {/* Body — both mounted; toggle via CSS to preserve chat state */}
                  <div className="flex-1 min-h-0 relative">
                    <div
                      className={rightTab === "ai" ? "h-full" : "hidden"}
                    >
                      <Suspense fallback={<PanelSpinner color="indigo" />}>
                        <VideoChatbot
                          courseId={courseId}
                          lectureId={currentLecture?.lectureId ?? "default"}
                          lectureTitle={activeLectureTitle}
                          onClose={() => setRightTab("contents")}
                        />
                      </Suspense>
                    </div>
                    <div
                      className={
                        rightTab === "contents" ? "h-full" : "hidden"
                      }
                    >
                      {contentsList}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Footer />
    </>
  );
};

export default Player;
