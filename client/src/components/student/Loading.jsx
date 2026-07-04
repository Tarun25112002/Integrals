import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useEffect, useContext } from "react";
import axios from "axios";
import { AppContext } from "../../context/AppContext.jsx";

const Loading = () => {
  const { path } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { backendUrl, fetchUserEnrolledCourses } = useContext(AppContext);

  useEffect(() => {
    if (!path) return;

    const params = new URLSearchParams(location.search);
    const sessionId = params.get("session_id");

    if (sessionId) {
      axios
        .get(`${backendUrl}/api/user/verify-payment`, { params: { session_id: sessionId } })
        .catch(() => {})
        .finally(async () => {
          // Pull the freshly-bound enrollment into context before landing, so
          // the purchased course shows up immediately without a manual refresh.
          try {
            await fetchUserEnrolledCourses();
          } catch {
            // non-fatal; the destination page also refetches on mount
          }
          navigate(`/${path}`);
        });
    } else {
      const timer = setTimeout(() => {
        navigate(`/${path}`);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [path, location.search]);
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-cyan-100/30 to-transparent">
      <div className="flex flex-col items-center gap-4">
        {/* Spinner */}
        <div className="relative">
          {/* Outer ring */}
          <div className="w-16 h-16 border-4 border-gray-200 rounded-full"></div>
          {/* Spinning ring */}
          <div className="absolute top-0 left-0 w-16 h-16 border-4 border-transparent border-t-blue-600 rounded-full animate-spin"></div>
        </div>

        {/* Loading text */}
        <div className="flex items-center gap-2">
          <span className="text-gray-600 font-medium">Loading</span>
          <div className="flex gap-1">
            <span
              className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce"
              style={{ animationDelay: "0ms" }}
            ></span>
            <span
              className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce"
              style={{ animationDelay: "150ms" }}
            ></span>
            <span
              className="w-1.5 h-1.5 bg-blue-600 rounded-full animate-bounce"
              style={{ animationDelay: "300ms" }}
            ></span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Loading;
