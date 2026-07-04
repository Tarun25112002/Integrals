import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import { toast } from "react-toastify";
import { useAuthContext } from "../../context/AuthContext";

const roles = [
  {
    key: "student",
    title: "I'm a Student",
    text: "Learn from expert-led courses with an AI tutor, auto-generated notes, and progress tracking.",
    perks: ["Enroll in any course", "Ask AI on every lecture", "Download AI revision notes"],
    icon: (
      <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path d="M12 14l9-5-9-5-9 5 9 5z" />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z"
        />
      </svg>
    ),
  },
  {
    key: "educator",
    title: "I'm an Educator",
    text: "Publish courses, track revenue in ₹, and manage your students from a dedicated dashboard.",
    perks: ["Build & sell courses", "Live revenue analytics", "Student management suite"],
    icon: (
      <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z"
        />
      </svg>
    ),
  },
];

const Onboarding = () => {
  const { user, getToken, applySession, backendUrl } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || "/";

  const [selected, setSelected] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const handleContinue = async () => {
    if (!selected || submitting) return;

    if (selected === "student") {
      // student is the default persisted role - nothing to update
      navigate(from, { replace: true });
      return;
    }

    setSubmitting(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        `${backendUrl}/api/auth/become-educator`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (data.success) {
        applySession(data.token, data.user);
        toast.success("Educator workspace unlocked!");
        navigate("/educator", { replace: true });
      } else {
        toast.error(data.message || "Could not update your role");
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not update your role");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-gradient-to-br from-slate-50 via-blue-50 to-cyan-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      <div className="w-full max-w-3xl">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="text-center mb-10"
        >
          <p className="text-sm font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-3">
            Welcome{user?.firstName ? `, ${user.firstName}` : ""} 👋
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 dark:text-gray-100 mb-3">
            How will you use Integrals?
          </h1>
          <p className="text-gray-500 dark:text-gray-400 max-w-lg mx-auto">
            Pick the experience built for you. You can always become an educator
            later from your profile menu.
          </p>
        </motion.div>

        <div className="grid sm:grid-cols-2 gap-5 mb-10">
          {roles.map((role, i) => {
            const active = selected === role.key;
            return (
              <motion.button
                key={role.key}
                type="button"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.1 + i * 0.08, ease: "easeOut" }}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setSelected(role.key)}
                aria-pressed={active}
                className={`relative text-left rounded-2xl p-7 border-2 transition-colors cursor-pointer bg-white/80 dark:bg-gray-800/80 backdrop-blur-xl shadow-sm ${
                  active
                    ? "border-blue-600 shadow-lg shadow-blue-100 dark:shadow-blue-900/30"
                    : "border-transparent hover:border-blue-200 dark:hover:border-blue-700"
                }`}
              >
                {active && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    className="absolute top-4 right-4 w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  </motion.span>
                )}
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center mb-5 transition-colors ${
                    active ? "bg-blue-600 text-white" : "bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400"
                  }`}
                >
                  {role.icon}
                </div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-1.5">{role.title}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed mb-4">{role.text}</p>
                <ul className="space-y-1.5">
                  {role.perks.map((perk) => (
                    <li key={perk} className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                      <svg
                        className="w-4 h-4 text-blue-500 flex-shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                      </svg>
                      {perk}
                    </li>
                  ))}
                </ul>
              </motion.button>
            );
          })}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35 }}
          className="flex flex-col items-center gap-4"
        >
          <button
            onClick={handleContinue}
            disabled={!selected || submitting}
            className="w-full sm:w-72 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white font-semibold py-3.5 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
          >
            {submitting && (
              <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
            )}
            {selected ? "Continue" : "Select a role to continue"}
          </button>
          <button
            onClick={() => navigate(from, { replace: true })}
            className="text-sm text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer"
          >
            Skip for now — continue as student
          </button>
        </motion.div>
      </div>
    </div>
  );
};

export default Onboarding;
