import { useState, useContext, useEffect, useCallback } from "react";
import axios from "axios";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { AppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";

const FILE_ICONS = { pdf: "📕", docx: "📘", doc: "📘", txt: "📄", md: "📝" };

// Student panel: auto-generate structured study notes from the current
// lecture's video transcript or any uploaded course document.
const NotesPanel = ({ courseId, lectureId, lectureTitle, onClose }) => {
  const [source, setSource] = useState({ type: "lecture" }); // or {type:'document', doc}
  const [documents, setDocuments] = useState([]);
  const [note, setNote] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState(null);
  const { backendUrl } = useContext(AppContext);
  const { getToken } = useAuth();

  // Load available course documents for the source picker
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const { data } = await axios.get(
          `${backendUrl}/api/rag/documents/${courseId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!cancelled && data.success) {
          setDocuments(
            (data.documents || []).filter((d) => d.status === "ready")
          );
        }
      } catch {
        /* documents list is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [backendUrl, courseId, getToken]);

  // Load any cached note whenever the selected source changes
  const loadCachedNote = useCallback(async () => {
    setNote(null);
    setError(null);
    try {
      const params =
        source.type === "document"
          ? { documentId: source.doc._id }
          : { lectureId };
      const token = await getToken();
      const { data } = await axios.get(
        `${backendUrl}/api/rag/notes/${courseId}`,
        { params, headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success && data.exists) setNote(data.note);
    } catch {
      /* no cached note is fine */
    }
  }, [backendUrl, courseId, lectureId, source, getToken]);

  useEffect(() => {
    loadCachedNote();
  }, [loadCachedNote]);

  // Reset to lecture source when the lecture changes
  useEffect(() => {
    setSource({ type: "lecture" });
  }, [lectureId]);

  const generateNotes = async (force = false) => {
    setIsLoading(true);
    setError(null);
    setStatusText(
      source.type === "lecture"
        ? "Fetching transcript & generating notes… this can take up to a minute for new videos"
        : "Generating notes from the document…"
    );
    try {
      const token = await getToken();
      const url =
        source.type === "document"
          ? `${backendUrl}/api/rag/notes/document`
          : `${backendUrl}/api/rag/notes/lecture`;
      const body =
        source.type === "document"
          ? { documentId: source.doc._id, force }
          : { courseId, lectureId, force };
      const { data } = await axios.post(url, body, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 180000,
      });
      if (data.success) {
        setNote(data.note);
      } else {
        setError(data.message || "Failed to generate notes");
      }
    } catch (err) {
      const retryAfter = err?.response?.data?.retryAfterSeconds;
      setError(
        err?.response?.status === 429
          ? `AI is rate-limited. Try again in ${retryAfter || 60}s.`
          : err?.response?.data?.message || err.message || "Failed to generate notes"
      );
    } finally {
      setIsLoading(false);
      setStatusText("");
    }
  };

  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const triggerBlobDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadNotes = () => {
    if (!note) return;
    const blob = new Blob([note.contentMarkdown], { type: "text/markdown" });
    triggerBlobDownload(
      blob,
      `${(note.title || "notes").replace(/[^\w\s-]/g, "")}-notes.md`
    );
  };

  // Backend-generated, print-ready PDF of the cached note.
  const downloadPdf = async () => {
    if (!note || downloadingPdf) return;
    setDownloadingPdf(true);
    setError(null);
    try {
      const token = await getToken();
      const params =
        source.type === "document"
          ? { documentId: source.doc._id }
          : { lectureId };
      const { data } = await axios.get(
        `${backendUrl}/api/rag/notes/${courseId}/pdf`,
        {
          params,
          headers: { Authorization: `Bearer ${token}` },
          responseType: "blob",
          timeout: 60000,
        }
      );
      triggerBlobDownload(
        data,
        `${(note.title || "notes").replace(/[^\w\s-]/g, "")}-notes.pdf`
      );
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err.message ||
          "Failed to download PDF"
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const sourceLabel =
    source.type === "lecture"
      ? lectureTitle || "Current lecture"
      : source.doc.title;

  return (
    <div className="h-full w-full bg-white shadow-lg flex flex-col rounded-xl border border-gray-200 overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-white/20 backdrop-blur rounded-xl flex items-center justify-center flex-shrink-0">
            <svg
              className="w-5 h-5 text-white"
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
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm text-white">AI Study Notes</h3>
            <p className="text-[10px] text-white/70 truncate max-w-[220px]">
              {sourceLabel}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-white/20 rounded-lg transition-colors"
          aria-label="Close"
        >
          <svg
            className="w-4 h-4 text-white"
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

      {/* Source picker */}
      <div className="px-3 py-2 bg-gray-50 border-b border-gray-100 flex items-center gap-1.5 overflow-x-auto">
        <button
          onClick={() => setSource({ type: "lecture" })}
          className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full transition-colors ${
            source.type === "lecture"
              ? "bg-emerald-600 text-white"
              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
          }`}
        >
          🎬 This lecture
        </button>
        {documents.map((doc) => (
          <button
            key={doc._id}
            onClick={() => setSource({ type: "document", doc })}
            className={`flex-shrink-0 text-xs px-3 py-1.5 rounded-full transition-colors max-w-[180px] truncate ${
              source.type === "document" && source.doc._id === doc._id
                ? "bg-emerald-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
            title={doc.title}
          >
            {FILE_ICONS[doc.fileType] || "📄"} {doc.title}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 bg-gradient-to-b from-gray-50/50 to-white">
        {isLoading ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-emerald-600 mb-4"></div>
            <p className="text-sm text-gray-600">{statusText}</p>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <p className="text-3xl mb-3">⚠️</p>
            <p className="text-sm text-red-600 mb-4">{error}</p>
            <button
              onClick={() => generateNotes(false)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              Try again
            </button>
          </div>
        ) : note ? (
          <div className="prose prose-sm max-w-none text-gray-800">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeSanitize]}
              components={{
                h1: (props) => (
                  <h1 {...props} className="text-lg font-bold text-gray-900 mt-2" />
                ),
                h2: (props) => (
                  <h2
                    {...props}
                    className="text-base font-bold text-gray-900 mt-4 mb-2 pb-1 border-b border-gray-100"
                  />
                ),
                h3: (props) => (
                  <h3 {...props} className="text-sm font-semibold text-gray-900 mt-3" />
                ),
                p: (props) => (
                  <p {...props} className="text-sm leading-relaxed text-gray-800 my-2" />
                ),
                ul: (props) => <ul {...props} className="my-2 list-disc pl-5" />,
                ol: (props) => <ol {...props} className="my-2 list-decimal pl-5" />,
                li: (props) => <li {...props} className="my-1 text-sm" />,
                pre: (props) => (
                  <pre
                    {...props}
                    className="my-3 overflow-x-auto rounded-lg bg-gray-900 p-3 text-gray-100 text-[12px]"
                  />
                ),
                code: (props) => (
                  <code
                    {...props}
                    className="rounded bg-gray-100 px-1 py-0.5 text-[12px] text-gray-800"
                  />
                ),
                table: (props) => (
                  <div className="my-3 overflow-x-auto">
                    <table {...props} className="w-full border-collapse text-sm" />
                  </div>
                ),
                th: (props) => (
                  <th
                    {...props}
                    className="border border-gray-200 bg-gray-50 px-2 py-1 text-left font-semibold"
                  />
                ),
                td: (props) => (
                  <td {...props} className="border border-gray-200 px-2 py-1" />
                ),
              }}
            >
              {note.contentMarkdown}
            </ReactMarkdown>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <p className="text-4xl mb-3">📝</p>
            <p className="text-sm font-medium text-gray-800 mb-1">
              No notes yet for this {source.type === "lecture" ? "lecture" : "document"}
            </p>
            <p className="text-xs text-gray-500 mb-4">
              Generate structured study notes with key concepts, definitions
              and revision questions — created strictly from the{" "}
              {source.type === "lecture" ? "video content" : "document"}.
            </p>
            <button
              onClick={() => generateNotes(false)}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2"
            >
              ✨ Generate Notes
            </button>
          </div>
        )}
      </div>

      {/* Footer actions */}
      {note && !isLoading && (
        <div className="px-3 py-2 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
          <span className="text-[10px] text-gray-500">
            {note.wordCount} words{note.model ? ` • ${note.model}` : ""}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => generateNotes(true)}
              className="text-xs px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
            >
              🔄 Regenerate
            </button>
            <button
              onClick={downloadNotes}
              className="text-xs px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
            >
              ⬇ .md
            </button>
            <button
              onClick={downloadPdf}
              disabled={downloadingPdf}
              className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
            >
              {downloadingPdf ? "Preparing…" : "📄 Download PDF"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotesPanel;
