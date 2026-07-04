import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

const TOKEN_KEY = "integrals_token";
const backendUrl = import.meta.env.VITE_BACKEND_URL;

const AuthContext = createContext(null);

const readToken = () => {
  try {
    const t = localStorage.getItem(TOKEN_KEY);
    return t && t !== "null" && t !== "undefined" ? t : null;
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [rawUser, setRawUser] = useState(null);
  // Synchronous init: with no stored token we are definitively signed out, so
  // the very first render is already "loaded" - no async gap that flashes the
  // wrong layout or bounces routing. A token defers isLoaded until /me resolves.
  const [isLoaded, setIsLoaded] = useState(() => !readToken());
  const navigate = useNavigate();

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setRawUser(null);
  }, []);

  const fetchMe = useCallback(async () => {
    const token = readToken();
    if (!token) {
      setRawUser(null);
      setIsLoaded(true);
      return null;
    }
    try {
      const { data } = await axios.get(`${backendUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        setRawUser(data.user);
        return data.user;
      }
      clearSession();
    } catch (error) {
      if (error.response?.status === 401) clearSession();
    } finally {
      setIsLoaded(true);
    }
    return null;
  }, [clearSession]);

  useEffect(() => {
    fetchMe();
  }, [fetchMe]);

  // Called by login/register/become-educator to store a fresh session
  const applySession = useCallback((token, user) => {
    localStorage.setItem(TOKEN_KEY, token);
    setRawUser(user);
    setIsLoaded(true);
  }, []);

  const signOut = useCallback(() => {
    clearSession();
    navigate("/");
  }, [clearSession, navigate]);

  const getToken = useCallback(
    async () => localStorage.getItem(TOKEN_KEY),
    []
  );

  const openSignIn = useCallback(() => navigate("/login"), [navigate]);

  // Clerk-compatible user shape so existing components keep working
  const user = useMemo(() => {
    if (!rawUser) return null;
    const name = rawUser.name || "";
    return {
      id: rawUser._id,
      _id: rawUser._id,
      fullName: name,
      firstName: name.split(" ")[0],
      email: rawUser.email,
      imageUrl: rawUser.imageUrl,
      role: rawUser.role,
      publicMetadata: { role: rawUser.role },
      enrolledCourses: rawUser.enrolledCourses || [],
      reload: fetchMe,
    };
  }, [rawUser, fetchMe]);

  const value = useMemo(
    () => ({
      user,
      isLoaded,
      isSignedIn: !!user,
      getToken,
      applySession,
      signOut,
      openSignIn,
      refreshUser: fetchMe,
      backendUrl,
    }),
    [user, isLoaded, getToken, applySession, signOut, openSignIn, fetchMe]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuthContext = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuthContext must be used inside AuthProvider");
  return ctx;
};

// ---- Clerk-compatible hooks (drop-in replacements) ----

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const { getToken, isLoaded, isSignedIn, signOut, user } = useAuthContext();
  return { getToken, isLoaded, isSignedIn, signOut, userId: user?.id ?? null };
};

// eslint-disable-next-line react-refresh/only-export-components
export const useUser = () => {
  const { user, isLoaded, isSignedIn } = useAuthContext();
  return { user, isLoaded, isSignedIn };
};

// eslint-disable-next-line react-refresh/only-export-components
export const useClerk = () => {
  const { openSignIn, signOut } = useAuthContext();
  return { openSignIn, signOut };
};

// Avatar dropdown replacing Clerk's <UserButton />
export const UserButton = () => {
  const { user, signOut } = useAuthContext();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onEscape = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center rounded-full ring-2 ring-transparent hover:ring-blue-300 focus:outline-none focus:ring-blue-400 transition-all cursor-pointer"
        aria-label="Account menu"
        aria-expanded={open}
      >
        <img
          src={user.imageUrl}
          alt={user.fullName}
          className="w-9 h-9 rounded-full object-cover"
          referrerPolicy="no-referrer"
        />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-lg border border-gray-200 py-2 z-50 text-left">
          <div className="px-4 py-3 border-b border-gray-100">
            <p className="font-semibold text-gray-800 truncate">
              {user.fullName}
            </p>
            <p className="text-sm text-gray-500 truncate">{user.email}</p>
            <span className="inline-block mt-1.5 text-[11px] font-semibold uppercase tracking-wide bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
              {user.role}
            </span>
          </div>
          <button
            onClick={() => {
              setOpen(false);
              navigate("/my-enrollments");
            }}
            className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-sky-50 transition-colors cursor-pointer"
          >
            My learning
          </button>
          {user.role === "educator" && (
            <button
              onClick={() => {
                setOpen(false);
                navigate("/educator");
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-sky-50 transition-colors cursor-pointer"
            >
              Educator dashboard
            </button>
          )}
          <div className="border-t border-gray-100 mt-1 pt-1">
            <button
              onClick={() => {
                setOpen(false);
                signOut();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
