import { useState, useContext, useEffect, useCallback } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";

const SOURCE_LABELS = {
  manual: "Manual",
  "youtube-captions": "YouTube captions",
  "gemini-video": "AI transcribed",
};

const TranscriptionManager = ({ courseId, courseContent, onClose }) => {
  const [selectedLecture, setSelectedLecture] = useState(null);
  const [transcription, setTranscription] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [ingestStatus, setIngestStatus] = useState({});
  const [ingestingLectureId, setIngestingLectureId] = useState(null);
  const [bulkProgress, setBulkProgress] = useState(null);
  const { backendUrl } = useContext(AppContext);
  const { getToken } = useAuth();

  const allLectures = (courseContent || []).flatMap((chapter) =>
    (chapter.chapterContent || []).map((lecture) => ({
      ...lecture,
      chapterTitle: chapter.chapterTitle,
    }))
  );

  const refreshIngestStatus = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get(
        `${backendUrl}/api/rag/ingest/status/${courseId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) setIngestStatus(data.lectures || {});
    } catch (error) {
      console.error("Error fetching ingest status:", error);
    }
  }, [backendUrl, courseId, getToken]);

  useEffect(() => {
    refreshIngestStatus();
  }, [refreshIngestStatus]);

  const handleLectureSelect = async (chapter, lecture) => {
    setSelectedLecture({
      lectureId: lecture.lectureId,
      lectureTitle: lecture.lectureTitle,
      chapterTitle: chapter.chapterTitle,
    });

    setIsFetching(true);
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/chatbot/transcription/${courseId}/${lecture.lectureId}`
      );
      if (data.success && data.exists) {
        setTranscription(data.transcription.content);
      } else {
        setTranscription("");
      }
    } catch (error) {
      console.error("Error fetching transcription:", error);
      setTranscription("");
    } finally {
      setIsFetching(false);
    }
  };

  // Auto-fetch a single lecture's transcript from its YouTube video.
  const ingestLecture = async (lectureId, { silent = false, force = false } = {}) => {
    try {
      const token = await getToken();
      const { data } = await axios.post(
        `${backendUrl}/api/rag/ingest/lecture`,
        { courseId, lectureId, force },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        if (!silent) {
          toast.success(
            data.status === "exists"
              ? "Transcript already ingested"
              : `Transcript fetched (${SOURCE_LABELS[data.source] || data.source}, ${
                  data.wordCount
                } words)`
          );
        }
        return { ok: true, ...data };
      }
      if (!silent) toast.error(data.message || "Failed to fetch transcript");
      return { ok: false, message: data.message };
    } catch (error) {
      const message =
        error?.response?.data?.message || error.message || "Failed";
      if (!silent) toast.error(message);
      return { ok: false, message };
    }
  };

  const handleAutoFetch = async (force = false) => {
    if (!selectedLecture) return;
    setIngestingLectureId(selectedLecture.lectureId);
    const result = await ingestLecture(selectedLecture.lectureId, { force });
    setIngestingLectureId(null);
    if (result.ok) {
      await refreshIngestStatus();
      // Reload the transcript text into the editor
      try {
        const { data } = await axios.get(
          `${backendUrl}/api/chatbot/transcription/${courseId}/${selectedLecture.lectureId}`
        );
        if (data.success && data.exists) {
          setTranscription(data.transcription.content);
        }
      } catch {
        /* editor refresh is best-effort */
      }
    }
  };

  // Fetch transcripts for every lecture, one at a time (keeps within free-tier
  // rate limits and shows progress).
  const handleAutoFetchAll = async () => {
    setBulkProgress({ done: 0, total: allLectures.length, failed: 0 });
    let failed = 0;
    for (let i = 0; i < allLectures.length; i++) {
      const lecture = allLectures[i];
      setIngestingLectureId(lecture.lectureId);
      const result = await ingestLecture(lecture.lectureId, { silent: true });
      if (!result.ok) failed += 1;
      setBulkProgress({ done: i + 1, total: allLectures.length, failed });
    }
    setIngestingLectureId(null);
    await refreshIngestStatus();
    if (failed === 0) {
      toast.success(`All ${allLectures.length} lecture transcripts ready!`);
    } else {
      toast.warn(
        `${allLectures.length - failed}/${allLectures.length} transcripts fetched (${failed} failed — check the videos have audio/captions)`
      );
    }
    setTimeout(() => setBulkProgress(null), 4000);
  };

  const handleSave = async () => {
    if (!selectedLecture || !transcription.trim()) {
      toast.error("Please select a lecture and enter transcription");
      return;
    }

    setIsLoading(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        `${backendUrl}/api/chatbot/transcription`,
        {
          courseId,
          lectureId: selectedLecture.lectureId,
          content: transcription,
        },
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (data.success) {
        toast.success("Transcription saved and indexed!");
        refreshIngestStatus();
      } else {
        toast.error(data.message || "Failed to save transcription");
      }
    } catch (error) {
      console.error("Error saving transcription:", error);
      toast.error("Failed to save transcription");
    } finally {
      setIsLoading(false);
    }
  };

  const selectedStatus = selectedLecture
    ? ingestStatus[selectedLecture.lectureId]
    : null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white p-4 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold">Manage Video Transcriptions</h2>
            <p className="text-sm text-blue-100">
              Auto-fetch from YouTube or paste manually to power AI Q&A and
              notes
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleAutoFetchAll}
              disabled={Boolean(bulkProgress) || allLectures.length === 0}
              className="text-xs font-semibold px-3 py-2 rounded-lg bg-white/20 hover:bg-white/30 disabled:opacity-50 transition-colors"
            >
              {bulkProgress
                ? `Fetching ${bulkProgress.done}/${bulkProgress.total}...`
                : "⚡ Auto-fetch all"}
            </button>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/20 rounded-full transition-colors"
            >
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
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Lecture List */}
          <div className="w-1/3 border-r border-gray-200 overflow-y-auto">
            <div className="p-4">
              <h3 className="font-semibold text-gray-700 mb-3">
                Select a Lecture
              </h3>
              {courseContent?.map((chapter, chapterIndex) => (
                <div key={chapterIndex} className="mb-4">
                  <h4 className="text-sm font-medium text-gray-500 mb-2">
                    {chapter.chapterTitle}
                  </h4>
                  <div className="space-y-1">
                    {chapter.chapterContent?.map((lecture, lectureIndex) => {
                      const status = ingestStatus[lecture.lectureId];
                      const isIngesting =
                        ingestingLectureId === lecture.lectureId;
                      return (
                        <button
                          key={lectureIndex}
                          onClick={() => handleLectureSelect(chapter, lecture)}
                          className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between gap-2 ${
                            selectedLecture?.lectureId === lecture.lectureId
                              ? "bg-blue-100 text-blue-700 font-medium"
                              : "hover:bg-gray-100 text-gray-700"
                          }`}
                        >
                          <span className="truncate">
                            {lecture.lectureTitle}
                          </span>
                          {isIngesting ? (
                            <span className="w-3 h-3 flex-shrink-0 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
                          ) : status?.exists ? (
                            <span
                              className="w-2 h-2 flex-shrink-0 rounded-full bg-green-500"
                              title={`Transcript ready (${
                                SOURCE_LABELS[status.source] || status.source
                              })`}
                            />
                          ) : (
                            <span
                              className="w-2 h-2 flex-shrink-0 rounded-full bg-gray-300"
                              title="No transcript yet"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Transcription Editor */}
          <div className="flex-1 flex flex-col p-4">
            {selectedLecture ? (
              <>
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-gray-800">
                      {selectedLecture.lectureTitle}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {selectedLecture.chapterTitle}
                    </p>
                    {selectedStatus?.exists && (
                      <span className="inline-flex items-center gap-1 mt-1 text-[11px] bg-green-50 text-green-700 px-2 py-0.5 rounded-full">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                        {SOURCE_LABELS[selectedStatus.source] ||
                          selectedStatus.source}{" "}
                        • {selectedStatus.wordCount} words •{" "}
                        {selectedStatus.embeddedChunkCount} chunks indexed
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => handleAutoFetch(Boolean(selectedStatus?.exists))}
                    disabled={ingestingLectureId === selectedLecture.lectureId}
                    className="flex-shrink-0 flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
                  >
                    {ingestingLectureId === selectedLecture.lectureId ? (
                      <>
                        <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        Fetching...
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-4 h-4"
                          fill="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path d="M23.498 6.186a3.016 3.016 0 00-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 00.502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 002.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 002.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                        </svg>
                        {selectedStatus?.exists
                          ? "Re-fetch from YouTube"
                          : "Auto-fetch from YouTube"}
                      </>
                    )}
                  </button>
                </div>

                {isFetching ? (
                  <div className="flex-1 flex items-center justify-center">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                  </div>
                ) : (
                  <>
                    <textarea
                      value={transcription}
                      onChange={(e) => setTranscription(e.target.value)}
                      placeholder="Click 'Auto-fetch from YouTube' to pull this video's transcript automatically, or paste it here manually..."
                      className="flex-1 p-4 border border-gray-300 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    />

                    <div className="mt-4 flex items-center justify-between">
                      <p className="text-sm text-gray-500">
                        {transcription.split(/\s+/).filter(Boolean).length}{" "}
                        words
                      </p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setTranscription("")}
                          className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                        >
                          Clear
                        </button>
                        <button
                          onClick={handleSave}
                          disabled={isLoading || !transcription.trim()}
                          className="px-6 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                        >
                          {isLoading ? (
                            <>
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                              Saving...
                            </>
                          ) : (
                            <>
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
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                              Save Transcription
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-gray-500">
                <div className="text-center">
                  <svg
                    className="w-16 h-16 mx-auto mb-4 text-gray-300"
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
                  <p>Select a lecture, then auto-fetch its YouTube transcript</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Tips */}
        <div className="bg-blue-50 border-t border-blue-100 p-4">
          <h4 className="text-sm font-semibold text-blue-800 mb-2">
            💡 How it works
          </h4>
          <ul className="text-xs text-blue-700 space-y-1">
            <li>
              • Auto-fetch pulls the video's YouTube captions; if a video has
              no captions, AI transcribes it directly (slower)
            </li>
            <li>
              • Transcripts are chunked and semantically indexed so the AI
              answers strictly from the video content
            </li>
            <li>
              • Students can then ask questions and generate study notes for
              each lecture
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};

export default TranscriptionManager;
