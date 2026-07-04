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
import Youtube from "react-youtube";
import DOMPurify from "dompurify";
import axios from "axios";
import { toast } from "react-toastify";
import Footer from "../../components/student/Footer";
import InteractiveRating from "../../components/student/InteractiveRating";

const VideoChatbot = lazy(() =>
  import("../../components/student/VideoChatbot")
);
const NotesPanel = lazy(() => import("../../components/student/NotesPanel"));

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

  const [showChatbot, setShowChatbot] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [currentLecture, setCurrentLecture] = useState(null);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Player handles so we can seek / set speed imperatively across both backends
  const ytPlayerRef = useRef(null);
  const videoRef = useRef(null);
  // Tracks which lecture we've already restored a timestamp for, so switching
  // lectures re-seeks but a re-render doesn't yank the user backwards.
  const resumedLectureRef = useRef(null);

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
    // Choose by the mounted player type - a stale YouTube handle can linger
    // after switching to an mp4 lecture, so never trust ref presence alone.
    if (playerData?.playerType === "youtube") {
      try {
        return ytPlayerRef.current?.getCurrentTime?.() ?? 0;
      } catch {
        return 0;
      }
    }
    if (playerData?.playerType === "video") {
      return videoRef.current?.currentTime ?? 0;
    }
    return 0;
  }, [playerData?.playerType]);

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

  // Apply the selected speed to whichever player is mounted.
  useEffect(() => {
    try {
      ytPlayerRef.current?.setPlaybackRate?.(playbackRate);
    } catch {
      // ignore
    }
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, playerData]);

  const applyYtResume = useCallback(
    (player) => {
      const lectureId = currentLecture?.lectureId;
      if (!lectureId || resumedLectureRef.current === lectureId) return;
      resumedLectureRef.current = lectureId;
      const t = getResumeTime(lectureId);
      if (t > 1) {
        try {
          player.seekTo(t, true);
        } catch {
          // ignore
        }
      }
    },
    [currentLecture?.lectureId, getResumeTime],
  );

  const handleVideoLoaded = useCallback(
    (e) => {
      const el = e.target;
      el.playbackRate = playbackRate;
      const lectureId = currentLecture?.lectureId;
      const t = getResumeTime(lectureId);
      if (t > 1 && (!el.duration || t < el.duration - 1)) {
        el.currentTime = t;
      }
    },
    [currentLecture?.lectureId, getResumeTime, playbackRate],
  );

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

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600"></div>
      </div>
    );
  }

  if (!courseData) {
    return (
      <div className="flex flex-col justify-center items-center h-screen gap-4 px-6 text-center">
        <p className="text-xl font-semibold text-gray-800">
          You are not enrolled in this course
        </p>
        <p className="text-gray-500">
          Enroll in the course to unlock its lectures, AI tutor and notes.
        </p>
        <a
          href={`/course/${courseId}`}
          className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-semibold transition-colors"
        >
          View course
        </a>
      </div>
    );
  }

  return (
    <>
      <div className="min-h-screen bg-gradient-to-b from-sky-50/60 to-white pt-16">
        <div className="max-w-[1800px] mx-auto">
          <div className="flex flex-col xl:flex-row gap-6 p-4 xl:p-6">
            {/* Left Section - Video Player & Details */}
            <div className="flex-1 xl:flex-[2]">
              <div className="flex flex-col gap-4 mb-4">
                <div className="bg-black rounded-xl overflow-hidden shadow-lg w-full">
                  <div className="aspect-video">
                    {playerData?.playerType === "youtube" ? (
                      <Youtube
                        videoId={playerData.videoId}
                        opts={{
                          height: "100%",
                          width: "100%",
                          playerVars: {
                            autoplay: 0,
                            modestbranding: 1,
                            rel: 0,
                          },
                        }}
                        className="w-full h-full"
                        onReady={(e) => {
                          ytPlayerRef.current = e.target;
                          try {
                            e.target.setPlaybackRate(playbackRate);
                          } catch {
                            // ignore
                          }
                        }}
                        onStateChange={(e) => {
                          // 1 = playing: restore position once it's actually rolling
                          if (e.data === 1) applyYtResume(e.target);
                        }}
                        onEnd={() =>
                          currentLecture &&
                          handleLectureComplete(currentLecture.lectureId)
                        }
                      />
                    ) : playerData?.playerType === "video" ? (
                      <video
                        ref={videoRef}
                        src={playerData.src}
                        controls
                        className="w-full h-full"
                        onLoadedMetadata={handleVideoLoaded}
                        onEnded={() =>
                          currentLecture &&
                          handleLectureComplete(currentLecture.lectureId)
                        }
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <div className="text-center">
                          <svg
                            className="w-16 h-16 mx-auto mb-4 text-gray-400"
                            fill="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path d="M8 5v14l11-7z" />
                          </svg>
                          <p className="text-gray-400">
                            Select a lecture to start
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {showChatbot && (
                  <div className="w-full h-[400px]">
                    <Suspense
                      fallback={
                        <div className="h-full w-full bg-white shadow-lg flex items-center justify-center rounded-xl border border-gray-200">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-600"></div>
                        </div>
                      }
                    >
                      <VideoChatbot
                        courseId={courseId}
                        lectureId={currentLecture?.lectureId ?? "default"}
                        lectureTitle={
                          currentLecture?.lectureTitle ||
                          courseData?.courseTitle ||
                          "Video Lecture"
                        }
                        onClose={() => setShowChatbot(false)}
                      />
                    </Suspense>
                  </div>
                )}

                {showNotes && (
                  <div className="w-full h-[500px]">
                    <Suspense
                      fallback={
                        <div className="h-full w-full bg-white shadow-lg flex items-center justify-center rounded-xl border border-gray-200">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
                        </div>
                      }
                    >
                      <NotesPanel
                        courseId={courseId}
                        lectureId={currentLecture?.lectureId ?? "default"}
                        lectureTitle={
                          currentLecture?.lectureTitle ||
                          courseData?.courseTitle ||
                          "Video Lecture"
                        }
                        onClose={() => setShowNotes(false)}
                      />
                    </Suspense>
                  </div>
                )}
              </div>

              {/* AI Action Buttons + playback speed */}
              {playerData && (
                <div className="flex flex-wrap justify-center items-center gap-3 -mt-2 mb-4">
                  <button
                    onClick={() => setShowChatbot(true)}
                    className="group flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-medium text-sm rounded-full shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
                  >
                    <svg
                      className="w-4 h-4 group-hover:scale-110 transition-transform"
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
                    <span>Ask AI</span>
                  </button>
                  <button
                    onClick={() => setShowNotes(true)}
                    className="group flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-medium text-sm rounded-full shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
                  >
                    <svg
                      className="w-4 h-4 group-hover:scale-110 transition-transform"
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
                    <span>Notes</span>
                  </button>

                  <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-full px-1.5 py-1 shadow-sm">
                    <span className="text-xs font-medium text-gray-500 px-1.5">
                      Speed
                    </span>
                    {[0.5, 1, 1.25, 1.5, 2].map((rate) => (
                      <button
                        key={rate}
                        onClick={() => setPlaybackRate(rate)}
                        className={`text-xs font-semibold px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                          playbackRate === rate
                            ? "bg-blue-600 text-white"
                            : "text-gray-600 hover:bg-gray-100"
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Course Details Card */}
              <div className="bg-white rounded-xl shadow-sm border border-blue-100 overflow-hidden hover:shadow-md transition-shadow duration-300">
                <div className="p-6 border-b border-blue-100 bg-gradient-to-br from-blue-50/50 to-white">
                  <h1 className="text-2xl font-bold text-gray-900 mb-4">
                    {courseData.courseTitle}
                  </h1>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-white rounded-lg p-3 border border-blue-100">
                      <span className="text-xs font-medium text-gray-500 block mb-1">
                        Total Lectures
                      </span>
                      <p className="text-lg font-bold text-gray-900">
                        {totalLectures}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-blue-100">
                      <span className="text-xs font-medium text-gray-500 block mb-1">
                        Chapters
                      </span>
                      <p className="text-lg font-bold text-gray-900">
                        {courseData.courseContent?.length || 0}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-blue-100">
                      <span className="text-xs font-medium text-gray-500 block mb-1">
                        Completed
                      </span>
                      <p className="text-lg font-bold text-gray-900">
                        {completedLectures.size}
                      </p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-blue-100">
                      <span className="text-xs font-medium text-gray-500 block mb-1">
                        Progress
                      </span>
                      <p className="text-lg font-bold text-blue-600">
                        {progress}%
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-6">
                  <h3 className="text-base font-bold text-gray-800 mb-4">
                    About this course
                  </h3>
                  <div
                    className="prose prose-sm max-w-none text-gray-600 leading-relaxed [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-gray-900 [&_h2]:mt-4 [&_h2]:mb-3 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-gray-800 [&_h3]:mt-4 [&_h3]:mb-2 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-3 [&_li]:mt-1 [&_strong]:text-gray-800"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(courseData.courseDescription),
                    }}
                  />
                </div>

                {courseData.educator && (
                  <div className="px-6 pb-6">
                    <div className="bg-gradient-to-br from-blue-50/50 to-sky-50/30 rounded-lg p-4 border border-blue-100">
                      <h4 className="text-sm font-bold text-gray-800 mb-1">
                        Instructor
                      </h4>
                      <p className="text-gray-700 font-medium">
                        {typeof courseData.educator === "object"
                          ? courseData.educator.name
                          : "Instructor"}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Rating and Reviews - stored on your account */}
              <div className="bg-white rounded-xl shadow-sm border border-blue-100 overflow-hidden mt-4">
                <div className="bg-gradient-to-br from-blue-50/50 to-white p-6 border-b border-blue-100">
                  <h3 className="text-lg font-bold text-gray-800 mb-1">
                    Rate this course
                  </h3>
                  <p className="text-sm text-gray-500 mb-4">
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
                    className="w-full p-3 border border-blue-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none bg-white"
                    rows="3"
                  />
                  <div className="flex justify-end mt-3">
                    <button
                      onClick={submitFeedback}
                      disabled={submittingReview}
                      className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-lg transition-colors cursor-pointer"
                    >
                      {submittingReview ? "Saving..." : "Submit feedback"}
                    </button>
                  </div>
                </div>

                {/* Reviews from all students */}
                <div className="p-6">
                  <h4 className="text-base font-bold text-gray-800 mb-4">
                    Student reviews ({reviews.length})
                  </h4>

                  <div className="space-y-4">
                    {reviews.length === 0 ? (
                      <div className="text-center py-8 text-gray-500">
                        <p className="text-sm">
                          No reviews yet. Finish a few lectures and be the
                          first to review this course.
                        </p>
                      </div>
                    ) : (
                      reviews.map((review) => (
                        <div
                          key={review._id}
                          className="bg-white border border-blue-100 rounded-lg p-4"
                        >
                          <div className="flex items-center gap-3 mb-2">
                            {review.user.imageUrl ? (
                              <img
                                src={review.user.imageUrl}
                                alt={review.user.name}
                                className="w-8 h-8 rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                                <span className="text-sm font-bold text-blue-700">
                                  {review.user.name.charAt(0)}
                                </span>
                              </div>
                            )}
                            <div className="flex-1">
                              <p className="text-sm font-semibold text-gray-800">
                                {review.user.name}
                              </p>
                              <p className="text-xs text-gray-500">
                                {new Date(review.createdAt).toLocaleDateString()}
                              </p>
                            </div>
                            <div className="flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <svg
                                  key={star}
                                  className={`w-4 h-4 ${
                                    star <= review.rating
                                      ? "text-yellow-400"
                                      : "text-gray-300"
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
                            <p className="text-gray-700 text-sm">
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

            {/* Right Section - Course Content Sidebar */}
            <div className="xl:flex-[1] xl:max-w-[420px]">
              <div className="bg-white rounded-xl shadow-sm border border-blue-100 overflow-hidden sticky top-20">
                <div className="bg-gradient-to-br from-blue-50 to-sky-50/50 border-b border-blue-100 p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg font-bold text-blue-700">
                      Course Content
                    </h2>
                    <span className="text-sm font-bold text-blue-700">
                      {progress}%
                    </span>
                  </div>

                  <div className="mb-3">
                    <div className="w-full bg-blue-100 rounded-full h-2.5 overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-blue-600 to-blue-500 h-2.5 rounded-full transition-all duration-500 ease-out"
                        style={{ width: `${progress}%` }}
                      ></div>
                    </div>
                  </div>

                  <p className="text-blue-600/80 text-sm">
                    {completedLectures.size} of {totalLectures} lectures
                    completed • {courseData.courseContent?.length || 0} chapters
                  </p>
                </div>

                <div className="max-h-[calc(100vh-250px)] overflow-y-auto">
                  <div className="divide-y divide-blue-100">
                    {courseData.courseContent?.map((chapter, index) => (
                      <div key={index} className="bg-white">
                        <button
                          onClick={() => toggleChapter(index)}
                          className="w-full flex items-center gap-3 p-4 hover:bg-sky-50/70 transition-all duration-200 group cursor-pointer"
                        >
                          <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-blue-100 group-hover:bg-blue-200 flex items-center justify-center transition-colors duration-200">
                            <span className="text-sm font-bold text-blue-700">
                              {index + 1}
                            </span>
                          </div>

                          <div className="flex-1 text-left">
                            <h3 className="font-semibold text-gray-800 text-sm group-hover:text-blue-700 transition-colors">
                              {chapter.chapterTitle}
                            </h3>
                            <div className="flex items-center gap-3 mt-1 text-xs text-gray-500">
                              <span>
                                {chapter.chapterContent?.length || 0} lectures
                              </span>
                              <span>•</span>
                              <span>{calculateChapterTime(chapter)}</span>
                            </div>
                          </div>

                          <svg
                            className={`flex-shrink-0 w-5 h-5 text-gray-400 group-hover:text-blue-600 transition-all duration-200 ${
                              expandedChapters.has(index)
                                ? "rotate-180"
                                : "rotate-0"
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
                          <div className="bg-sky-50/30">
                            {chapter.chapterContent?.map((lecture, i) => {
                              const lectureKey =
                                lecture.lectureId ?? `${index}-${i}`;
                              const isCompleted =
                                completedLectures.has(lectureKey);
                              const lecturePd = getPlayerDataFromUrl(
                                lecture.lectureUrl
                              );
                              const isActive =
                                !!playerData &&
                                !!lecturePd &&
                                lecturePd.playerType ===
                                  playerData.playerType &&
                                (lecturePd.playerType === "youtube"
                                  ? lecturePd.videoId === playerData.videoId
                                  : lecturePd.src === playerData.src);

                              return (
                                <div
                                  key={lectureKey}
                                  onClick={() => {
                                    const pd = getPlayerDataFromUrl(
                                      lecture.lectureUrl
                                    );
                                    if (pd) {
                                      setPlayerData(pd);
                                    } else {
                                      toast.error(
                                        "This lecture's video is unavailable"
                                      );
                                      return;
                                    }
                                    setCurrentLecture({
                                      lectureId: lectureKey,
                                      lectureTitle: lecture.lectureTitle,
                                      chapterTitle: chapter.chapterTitle,
                                    });
                                  }}
                                  className={`group flex items-start gap-3 p-3 pl-6 cursor-pointer transition-all duration-200 border-l-4 ${
                                    isActive
                                      ? "bg-sky-50/70 border-blue-500"
                                      : "border-transparent hover:bg-white hover:border-blue-200"
                                  }`}
                                >
                                  <div className="flex-shrink-0 mt-0.5">
                                    {isCompleted ? (
                                      <div className="w-6 h-6 bg-green-500 rounded-full flex items-center justify-center">
                                        <svg
                                          className="w-3.5 h-3.5 text-white"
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
                                      <div className="w-6 h-6 bg-blue-600 rounded-full flex items-center justify-center">
                                        <svg
                                          className="w-3 h-3 text-white"
                                          fill="currentColor"
                                          viewBox="0 0 24 24"
                                        >
                                          <path d="M8 5v14l11-7z" />
                                        </svg>
                                      </div>
                                    ) : (
                                      <div className="w-6 h-6 border-2 border-gray-300 rounded-full flex items-center justify-center group-hover:border-blue-400 transition-colors">
                                        <svg
                                          className="w-3 h-3 text-gray-400 group-hover:text-blue-500 transition-colors"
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
                                      className={`text-sm font-medium mb-1 ${
                                        isActive
                                          ? "text-blue-700"
                                          : "text-gray-800"
                                      }`}
                                    >
                                      {lecture.lectureTitle}
                                    </p>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-xs text-gray-500">
                                        {humanizeDuration(
                                          lecture.lectureDuration * 60 * 1000,
                                          {
                                            units: ["h", "m"],
                                            round: true,
                                          }
                                        )}
                                      </span>
                                      {lecture.isPreviewFree && (
                                        <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">
                                          Free Preview
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Mark complete - saved to your account */}
                                  {!isCompleted && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markLectureComplete(lectureKey);
                                      }}
                                      title="Mark as complete"
                                      className="flex-shrink-0 mt-0.5 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                    >
                                      <div className="w-5 h-5 rounded border-2 border-gray-300 hover:border-green-500 hover:bg-green-50 transition-colors" />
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
