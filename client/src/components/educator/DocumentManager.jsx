import { useState, useContext, useEffect, useCallback, useRef } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { AppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";

const FILE_ICONS = {
  pdf: "📕",
  docx: "📘",
  doc: "📘",
  txt: "📄",
  md: "📝",
};

const STATUS_STYLES = {
  ready: "bg-green-50 text-green-700",
  processing: "bg-amber-50 text-amber-700",
  failed: "bg-red-50 text-red-700",
};

// Educator modal: upload PDF/DOC/DOCX/TXT course materials that get chunked
// and embedded for document-based Q&A and note generation.
const DocumentManager = ({ courseId, courseTitle, onClose }) => {
  const [documents, setDocuments] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);
  const { backendUrl } = useContext(AppContext);
  const { getToken } = useAuth();

  const fetchDocuments = useCallback(async () => {
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/rag/documents/${courseId}`
      );
      if (data.success) setDocuments(data.documents);
    } catch (error) {
      console.error("Error fetching documents:", error);
      setDocuments([]);
    }
  }, [backendUrl, courseId]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleUpload = async () => {
    if (!selectedFile) {
      toast.error("Please choose a file first");
      return;
    }
    setIsUploading(true);
    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append("document", selectedFile);
      formData.append("courseId", courseId);
      if (title.trim()) formData.append("title", title.trim());

      const { data } = await axios.post(
        `${backendUrl}/api/rag/documents`,
        formData,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (data.success) {
        toast.success(
          `"${data.document.title}" uploaded and indexed (${data.document.chunkCount} chunks)`
        );
        setTitle("");
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        fetchDocuments();
      } else {
        toast.error(data.message || "Upload failed");
      }
    } catch (error) {
      toast.error(
        error?.response?.data?.message || error.message || "Upload failed"
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (doc) => {
    try {
      const token = await getToken();
      const { data } = await axios.delete(
        `${backendUrl}/api/rag/documents/${doc._id}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        toast.success("Document deleted");
        setDocuments((prev) => prev.filter((d) => d._id !== doc._id));
      } else {
        toast.error(data.message || "Delete failed");
      }
    } catch (error) {
      toast.error(
        error?.response?.data?.message || error.message || "Delete failed"
      );
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white p-4 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold">Course Materials</h2>
            <p className="text-sm text-indigo-100 truncate max-w-md">
              {courseTitle} — upload PDFs and docs for AI Q&A and notes
            </p>
          </div>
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

        {/* Upload area */}
        <div className="p-4 border-b border-gray-200 bg-gray-50">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (optional, defaults to file name)"
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.txt,.md"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="text-sm text-gray-600 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-indigo-100 file:text-indigo-700 file:text-sm file:font-medium hover:file:bg-indigo-200 file:cursor-pointer"
            />
            <button
              onClick={handleUpload}
              disabled={isUploading || !selectedFile}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2 justify-center"
            >
              {isUploading ? (
                <>
                  <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                  Indexing...
                </>
              ) : (
                "Upload & Index"
              )}
            </button>
          </div>
          <p className="text-[11px] text-gray-500 mt-2">
            Supported: PDF, DOC, DOCX, TXT, MD (max 20MB). Files are parsed,
            chunked and embedded so students can ask questions about them.
          </p>
        </div>

        {/* Document list */}
        <div className="flex-1 overflow-y-auto p-4">
          {documents === null ? (
            <div className="flex items-center justify-center py-10">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
            </div>
          ) : documents.length === 0 ? (
            <div className="text-center py-10 text-gray-500">
              <p className="text-4xl mb-3">📚</p>
              <p className="text-sm">
                No materials yet. Upload course PDFs, handouts or notes above.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => (
                <div
                  key={doc._id}
                  className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <span className="text-2xl">
                    {FILE_ICONS[doc.fileType] || "📄"}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-800 truncate">
                      {doc.title}
                    </p>
                    <p className="text-xs text-gray-500 truncate">
                      {doc.fileName} •{" "}
                      {Math.round((doc.textLength || 0) / 1000)}k chars •{" "}
                      {doc.chunkCount} chunks
                    </p>
                    {doc.status === "failed" && doc.error && (
                      <p className="text-xs text-red-600 truncate">
                        {doc.error}
                      </p>
                    )}
                  </div>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${
                      STATUS_STYLES[doc.status] || "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {doc.status}
                  </span>
                  <button
                    onClick={() => handleDelete(doc)}
                    className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    title="Delete document"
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
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DocumentManager;
