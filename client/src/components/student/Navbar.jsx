import { useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-toastify";
import axios from "axios";
import { assets } from "../../assets/assets";
import { AppContext } from "../../context/AppContext";
import { useAuthContext, UserButton } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";

const navLinkClass = ({ isActive }) =>
  `relative px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
    isActive
      ? "text-blue-700 dark:text-blue-400"
      : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
  }`;

const ActiveDot = () => (
  <motion.span
    layoutId="nav-active"
    className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400"
    transition={{ type: "spring", stiffness: 500, damping: 40 }}
  />
);

// Animated sun/moon theme toggle
const ThemeToggle = () => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  return (
    <button
      id="theme-toggle"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="relative w-9 h-9 flex items-center justify-center rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
    >
      <span className={`absolute transition-all duration-300 ${isDark ? "opacity-0 rotate-90 scale-50" : "opacity-100 rotate-0 scale-100"}`}>
        {/* Sun */}
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="5" strokeWidth="2" strokeLinecap="round" />
          <path strokeWidth="2" strokeLinecap="round" d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
        </svg>
      </span>
      <span className={`absolute transition-all duration-300 ${isDark ? "opacity-100 rotate-0 scale-100" : "opacity-0 -rotate-90 scale-50"}`}>
        {/* Moon */}
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
        </svg>
      </span>
    </button>
  );
};

const educatorMenu = [
  { to: "/educator", label: "Dashboard", exact: true },
  { to: "/educator/my-courses", label: "My courses" },
  { to: "/educator/add-course", label: "Add course" },
  { to: "/educator/student-enrolled", label: "Students enrolled" },
];

const Navbar = () => {
  const location = useLocation();
  const { navigate, isEducator, backendUrl, setIsEducator, enrolledCourses } =
    useContext(AppContext);
  const { user, getToken, applySession, openSignIn } = useAuthContext();

  const [upgrading, setUpgrading] = useState(false);
  const [educatorOpen, setEducatorOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const educatorRef = useRef(null);

  // Close menus on navigation
  useEffect(() => {
    setEducatorOpen(false);
    setMobileOpen(false);
  }, [location.pathname]);

  // Close educator dropdown on outside click / Escape
  useEffect(() => {
    if (!educatorOpen) return;
    const onClickOutside = (e) => {
      if (educatorRef.current && !educatorRef.current.contains(e.target)) {
        setEducatorOpen(false);
      }
    };
    const onEscape = (e) => e.key === "Escape" && setEducatorOpen(false);
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [educatorOpen]);

  const becomeEducator = async () => {
    if (isEducator) {
      navigate("/educator");
      return;
    }
    if (upgrading) return;
    setUpgrading(true);
    try {
      const token = await getToken();
      const { data } = await axios.post(
        backendUrl + "/api/auth/become-educator",
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (data.success) {
        applySession(data.token, data.user);
        setIsEducator(true);
        toast.success("You are now an educator!");
        navigate("/educator");
      } else {
        toast.error(data.message || "Failed to update role");
      }
    } catch (error) {
      toast.error(
        error.response?.data?.message || error.message || "Failed to update role",
      );
    } finally {
      setUpgrading(false);
    }
  };

  const enrolledCount = enrolledCourses?.length || 0;

  const links = (
    <>
      <NavLink to="/" end className={navLinkClass}>
        {({ isActive }) => (
          <>
            Home
            {isActive && <ActiveDot />}
          </>
        )}
      </NavLink>
      <NavLink to="/course-list" className={navLinkClass}>
        {({ isActive }) => (
          <>
            Courses
            {isActive && <ActiveDot />}
          </>
        )}
      </NavLink>
      {user && (
        <NavLink to="/my-enrollments" className={navLinkClass}>
          {({ isActive }) => (
            <>
              <span className="inline-flex items-center gap-1.5">
                My Learning
                {enrolledCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 inline-flex items-center justify-center rounded-full bg-blue-600 text-white text-[11px] font-semibold">
                    {enrolledCount}
                  </span>
                )}
              </span>
              {isActive && <ActiveDot />}
            </>
          )}
        </NavLink>
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-40 bg-white/85 dark:bg-gray-900/90 backdrop-blur-lg border-b border-gray-200 dark:border-gray-700/60 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Logo */}
        <Link to="/" className="flex-shrink-0" aria-label="Integrals home">
          <img src={assets.logo} alt="Integrals" className="w-28 lg:w-32" />
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1">{links}</nav>

        {/* Desktop right section */}
        <div className="hidden md:flex items-center gap-2">
          <ThemeToggle />
          {user ? (
            <>
              {isEducator ? (
                <div className="relative" ref={educatorRef}>
                  <button
                    onClick={() => setEducatorOpen((v) => !v)}
                    aria-expanded={educatorOpen}
                    aria-haspopup="menu"
                    className={`flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                      educatorOpen
                        ? "bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400"
                        : "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    Educator
                    <svg
                      className={`w-4 h-4 transition-transform ${educatorOpen ? "rotate-180" : ""}`}
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  <AnimatePresence>
                    {educatorOpen && (
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: -6, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.98 }}
                        transition={{ duration: 0.15, ease: "easeOut" }}
                        className="absolute right-0 mt-2 w-56 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 py-2 z-50"
                      >
                        {educatorMenu.map((item) => (
                          <Link
                            key={item.to}
                            to={item.to}
                            role="menuitem"
                            className="block px-4 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-sky-50 dark:hover:bg-blue-900/30 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                          >
                            {item.label}
                          </Link>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <button
                  onClick={becomeEducator}
                  disabled={upgrading}
                  className="px-3.5 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {upgrading ? "Setting up..." : "Teach on Integrals"}
                </button>
              )}
              <UserButton />
            </>
          ) : (
            <>
              <button
                onClick={() => openSignIn()}
                className="px-3.5 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                Sign in
              </button>
              <button
                onClick={() => navigate("/register")}
                className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2.5 rounded-full transition-colors cursor-pointer"
              >
                Create account
              </button>
            </>
          )}
        </div>

        {/* Mobile right section */}
        <div className="md:hidden flex items-center gap-2">
          {user && <UserButton />}
          <ThemeToggle />
          <button
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            className="p-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            {mobileOpen ? (
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.nav
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="md:hidden overflow-hidden border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 transition-colors"
          >
            <div className="px-4 py-4 flex flex-col gap-1">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `px-3 py-2.5 rounded-lg text-sm font-medium ${
                    isActive
                      ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400"
                      : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
                  }`
                }
              >
                Home
              </NavLink>
              <NavLink
                to="/course-list"
                className={({ isActive }) =>
                  `px-3 py-2.5 rounded-lg text-sm font-medium ${
                    isActive
                      ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400"
                      : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
                  }`
                }
              >
                Courses
              </NavLink>
              {user ? (
                <>
                  <NavLink
                    to="/my-enrollments"
                    className={({ isActive }) =>
                      `px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2 ${
                        isActive
                          ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400"
                          : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
                      }`
                    }
                  >
                    My Learning
                    {enrolledCount > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 inline-flex items-center justify-center rounded-full bg-blue-600 text-white text-[11px] font-semibold">
                        {enrolledCount}
                      </span>
                    )}
                  </NavLink>
                  {isEducator ? (
                    <>
                      <p className="px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        Educator
                      </p>
                      {educatorMenu.map((item) => (
                        <Link
                          key={item.to}
                          to={item.to}
                          className="px-3 py-2.5 rounded-lg text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
                        >
                          {item.label}
                        </Link>
                      ))}
                    </>
                  ) : (
                    <button
                      onClick={becomeEducator}
                      disabled={upgrading}
                      className="mt-1 px-3 py-2.5 rounded-lg text-sm font-medium text-left text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 cursor-pointer disabled:opacity-60"
                    >
                      {upgrading ? "Setting up..." : "Teach on Integrals"}
                    </button>
                  )}
                </>
              ) : (
                <div className="flex flex-col gap-2 pt-3 mt-2 border-t border-gray-100 dark:border-gray-700/60">
                  <button
                    onClick={() => openSignIn()}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    Sign in
                  </button>
                  <button
                    onClick={() => navigate("/register")}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    Create account
                  </button>
                </div>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
};

export default Navbar;
