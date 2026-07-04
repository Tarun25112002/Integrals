import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useEffect, useContext, useState } from "react";
import axios from "axios";
import { AppContext } from "../../context/AppContext.jsx";

const Loading = () => {
  const { path } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { backendUrl, fetchUserEnrolledCourses } = useContext(AppContext);
  const [statusMsg, setStatusMsg] = useState("Processing your payment…");

  useEffect(() => {
    if (!path) return;

    const params = new URLSearchParams(location.search);
    const sessionId = params.get("session_id");

    if (sessionId) {
      setStatusMsg("Verifying your payment…");
      axios
        .get(`${backendUrl}/api/user/verify-payment`, { params: { session_id: sessionId } })
        .then(({ data }) => {
          if (data.success) setStatusMsg("Payment confirmed! Enrolling you…");
          else setStatusMsg("Finalizing your enrollment…");
        })
        .catch(() => {
          setStatusMsg("Finalizing your enrollment…");
        })
        .finally(async () => {
          // Pull the freshly-bound enrollment into context before landing, so
          // the purchased course shows up immediately without a manual refresh.
          // Retry up to 3 times (1 s apart) in case the DB write is slightly
          // behind the redirect (race between webhook and verify-payment).
          setStatusMsg("Loading your courses…");
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await fetchUserEnrolledCourses();
              break; // success – stop retrying
            } catch {
              // non-fatal; wait 1 s then retry
              if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 1000));
              }
            }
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
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-cyan-100/30 dark:from-gray-900 to-transparent dark:to-gray-950">
      <div className="flex flex-col items-center gap-4">
        {/* Spinner */}
        <div className="relative">
          {/* Outer ring */}
          <div className="w-16 h-16 border-4 border-gray-200 dark:border-gray-700 rounded-full"></div>
          {/* Spinning ring */}
          <div className="absolute top-0 left-0 w-16 h-16 border-4 border-transparent border-t-blue-600 rounded-full animate-spin"></div>
        </div>

        {/* Loading text */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-gray-700 dark:text-gray-300 font-medium text-center">{statusMsg}</span>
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
