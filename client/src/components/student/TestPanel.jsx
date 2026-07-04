import { useState, useContext, useEffect, useCallback } from "react";
import axios from "axios";
import { AppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";

// Student panel: AI-generated test for the current lecture. The AI writes the
// questions from the lecture transcript, the student answers, and the AI
// grades short answers with per-question feedback.
const TestPanel = ({ courseId, lectureId, lectureTitle, onClose }) => {
  const [test, setTest] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [phase, setPhase] = useState("loading"); // loading | empty | intro | taking | grading | results
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [statusText, setStatusText] = useState("");
  const { backendUrl } = useContext(AppContext);
  const { getToken } = useAuth();

  const authHeaders = useCallback(async () => {
    const token = await getToken();
    return { Authorization: `Bearer ${token}` };
  }, [getToken]);

  // Load any cached test for this lecture
  useEffect(() => {
    let cancelled = false;
    setTest(null);
    setResult(null);
    setAnswers({});
    setError(null);
    setPhase("loading");
    (async () => {
      try {
        const headers = await authHeaders();
        const { data } = await axios.get(`${backendUrl}/api/test/${courseId}`, {
          params: { lectureId },
          headers,
        });
        if (cancelled) return;
        if (data.success && data.exists) {
          setTest(data.test);
          setAttempts(data.attempts || []);
          setPhase("intro");
        } else {
          setPhase("empty");
        }
      } catch {
        if (!cancelled) setPhase("empty");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [backendUrl, courseId, lectureId, authHeaders]);

  const generateTest = async (force = false) => {
    setPhase("loading");
    setError(null);
    setStatusText(
      "The AI is reading the lecture and writing your test… this can take up to a minute for new videos"
    );
    try {
      const headers = await authHeaders();
      const { data } = await axios.post(
        `${backendUrl}/api/test/generate`,
        { courseId, lectureId, force },
        { headers, timeout: 240000 }
      );
      if (data.success) {
        setTest(data.test);
        if (force) setAttempts([]);
        setAnswers({});
        setResult(null);
        setPhase("intro");
      } else {
        setError(data.message || "Failed to generate the test");
        setPhase("empty");
      }
    } catch (err) {
      const retryAfter = err?.response?.data?.retryAfterSeconds;
      setError(
        err?.response?.status === 429
          ? `AI is rate-limited. Try again in ${retryAfter || 60}s.`
          : err?.response?.data?.message || err.message || "Failed to generate the test"
      );
      setPhase("empty");
    } finally {
      setStatusText("");
    }
  };

  const submitTest = async () => {
    if (!test) return;
    setPhase("grading");
    setError(null);
    try {
      const headers = await authHeaders();
      const payload = test.questions.map((q) => ({
        questionIndex: q.index,
        ...(q.type === "mcq"
          ? { selectedIndex: answers[q.index] ?? null }
          : { textAnswer: answers[q.index] || "" }),
      }));
      const { data } = await axios.post(
        `${backendUrl}/api/test/submit`,
        { testId: test._id, answers: payload },
        { headers, timeout: 120000 }
      );
      if (data.success) {
        setResult(data);
        setAttempts((prev) => [
          { score: data.score, total: data.total, percent: data.percent, createdAt: new Date().toISOString() },
          ...prev,
        ]);
        setPhase("results");
      } else {
        setError(data.message || "Failed to grade the test");
        setPhase("taking");
      }
    } catch (err) {
      setError(
        err?.response?.data?.message || err.message || "Failed to grade the test"
      );
      setPhase("taking");
    }
  };

  const answeredCount = test
    ? test.questions.filter((q) =>
        q.type === "mcq"
          ? Number.isInteger(answers[q.index])
          : (answers[q.index] || "").trim()
      ).length
    : 0;

  const bestPercent = attempts.length
    ? Math.max(...attempts.map((a) => a.percent))
    : null;

  const scoreColor = (p) =>
    p >= 80 ? "text-green-600" : p >= 50 ? "text-amber-600" : "text-red-600";

  return (
    <div className="h-full w-full bg-white shadow-lg flex flex-col rounded-xl border border-gray-200 overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-violet-600 to-purple-600 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 bg-white/20 backdrop-blur rounded-xl flex items-center justify-center flex-shrink-0">
            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm text-white">AI Test</h3>
            <p className="text-[10px] text-white/70 truncate max-w-[220px]">
              {lectureTitle || "Current lecture"}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-white/20 rounded-lg transition-colors"
          aria-label="Close"
        >
          <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-gradient-to-b from-gray-50/50 to-white">
        {phase === "loading" || phase === "grading" ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-violet-600 mb-4"></div>
            <p className="text-sm text-gray-600">
              {phase === "grading"
                ? "The AI is grading your answers…"
                : statusText || "Loading…"}
            </p>
          </div>
        ) : phase === "empty" ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <p className="text-4xl mb-3">🧪</p>
            <p className="text-sm font-medium text-gray-800 mb-1">
              No test yet for this lecture
            </p>
            <p className="text-xs text-gray-500 mb-4 max-w-xs">
              The AI will write 10 questions (multiple choice + short answer)
              strictly from this lecture&apos;s content, then grade your answers
              with feedback.
            </p>
            {error && <p className="text-xs text-red-600 mb-3">{error}</p>}
            <button
              onClick={() => generateTest(false)}
              className="px-5 py-2.5 bg-violet-600 hover:bg-violet-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              ✨ Generate Test
            </button>
          </div>
        ) : phase === "intro" && test ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <p className="text-4xl mb-3">📝</p>
            <p className="text-sm font-semibold text-gray-800 mb-1">{test.title}</p>
            <p className="text-xs text-gray-500 mb-1">
              {test.questions.length} questions •{" "}
              {test.questions.filter((q) => q.type === "mcq").length} multiple
              choice, {test.questions.filter((q) => q.type === "short").length}{" "}
              short answer
            </p>
            {bestPercent !== null && (
              <p className="text-xs text-gray-500 mb-4">
                Attempts: {attempts.length} • Best score:{" "}
                <span className={`font-semibold ${scoreColor(bestPercent)}`}>
                  {bestPercent}%
                </span>
              </p>
            )}
            {error && <p className="text-xs text-red-600 mb-3">{error}</p>}
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => {
                  setAnswers({});
                  setResult(null);
                  setPhase("taking");
                }}
                className="px-5 py-2.5 bg-violet-600 hover:bg-violet-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                ▶ Start test
              </button>
              <button
                onClick={() => generateTest(true)}
                className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium rounded-lg transition-colors"
                title="Ask the AI for a fresh set of questions"
              >
                🔄 New questions
              </button>
            </div>
          </div>
        ) : phase === "taking" && test ? (
          <div className="p-4 space-y-5">
            {error && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
            {test.questions.map((q, qi) => (
              <div key={q.index} className="bg-white border border-gray-200 rounded-xl p-4">
                <p className="text-sm font-medium text-gray-900 mb-3">
                  <span className="inline-flex items-center justify-center w-6 h-6 mr-2 rounded-full bg-violet-100 text-violet-700 text-xs font-bold">
                    {qi + 1}
                  </span>
                  {q.question}
                </p>
                {q.type === "mcq" ? (
                  <div className="space-y-2">
                    {q.options.map((opt, oi) => (
                      <label
                        key={oi}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors text-sm ${
                          answers[q.index] === oi
                            ? "border-violet-500 bg-violet-50 text-violet-900"
                            : "border-gray-200 hover:border-violet-200 hover:bg-gray-50 text-gray-700"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${q.index}`}
                          checked={answers[q.index] === oi}
                          onChange={() =>
                            setAnswers((a) => ({ ...a, [q.index]: oi }))
                          }
                          className="mt-0.5 accent-violet-600"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <textarea
                    value={answers[q.index] || ""}
                    onChange={(e) =>
                      setAnswers((a) => ({ ...a, [q.index]: e.target.value }))
                    }
                    rows={3}
                    maxLength={2000}
                    placeholder="Type your answer in 1-3 sentences…"
                    className="w-full p-3 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent resize-none"
                  />
                )}
              </div>
            ))}
          </div>
        ) : phase === "results" && result ? (
          <div className="p-4 space-y-4">
            {/* Score card */}
            <div className="bg-gradient-to-br from-violet-50 to-purple-50 border border-violet-100 rounded-xl p-5 text-center">
              <p className={`text-4xl font-bold mb-1 ${scoreColor(result.percent)}`}>
                {result.percent}%
              </p>
              <p className="text-sm text-gray-700 font-medium">
                {result.score} / {result.total} points
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {result.percent >= 80
                  ? "Excellent! You've mastered this lecture. 🎉"
                  : result.percent >= 50
                  ? "Good effort — review the feedback below and try again."
                  : "Keep going — re-watch the lecture and retake the test."}
              </p>
            </div>

            {/* Per-question review */}
            {result.review.map((r, ri) => (
              <div
                key={r.index}
                className={`border rounded-xl p-4 ${
                  r.score === 1
                    ? "border-green-200 bg-green-50/40"
                    : r.score === 0.5
                    ? "border-amber-200 bg-amber-50/40"
                    : "border-red-200 bg-red-50/40"
                }`}
              >
                <p className="text-sm font-medium text-gray-900 mb-2">
                  <span className="mr-1.5">
                    {r.score === 1 ? "✅" : r.score === 0.5 ? "🟡" : "❌"}
                  </span>
                  {ri + 1}. {r.question}
                </p>
                {r.type === "mcq" ? (
                  <div className="space-y-1 mb-2">
                    {r.options.map((opt, oi) => (
                      <p
                        key={oi}
                        className={`text-xs px-2.5 py-1.5 rounded-lg ${
                          oi === r.correctIndex
                            ? "bg-green-100 text-green-800 font-medium"
                            : oi === r.selectedIndex
                            ? "bg-red-100 text-red-800 line-through"
                            : "text-gray-500"
                        }`}
                      >
                        {opt}
                        {oi === r.correctIndex && " ✓"}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-1.5 mb-2 text-xs">
                    <p className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700">
                      <span className="font-semibold">Your answer: </span>
                      {r.textAnswer || "(no answer)"}
                    </p>
                    <p className="px-2.5 py-1.5 rounded-lg bg-green-100 text-green-800">
                      <span className="font-semibold">Reference answer: </span>
                      {r.modelAnswer}
                    </p>
                  </div>
                )}
                {r.feedback && (
                  <p className="text-xs text-gray-600 italic">{r.feedback}</p>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Footer actions */}
      {phase === "taking" && test && (
        <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
          <span className="text-xs text-gray-500">
            {answeredCount} / {test.questions.length} answered
          </span>
          <button
            onClick={submitTest}
            className="px-5 py-2 bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            Submit for grading
          </button>
        </div>
      )}
      {phase === "results" && (
        <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2">
          <button
            onClick={() => generateTest(true)}
            className="text-xs px-3 py-2 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
          >
            🔄 New questions
          </button>
          <button
            onClick={() => {
              setAnswers({});
              setResult(null);
              setPhase("taking");
            }}
            className="text-xs px-4 py-2 rounded-lg bg-violet-600 text-white hover:bg-violet-700 transition-colors font-semibold"
          >
            ↻ Retake test
          </button>
        </div>
      )}
    </div>
  );
};

export default TestPanel;
