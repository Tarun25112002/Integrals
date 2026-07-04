import { Routes, Route, useMatch, Navigate, useLocation } from "react-router-dom";
import { lazy, Suspense } from "react";
import Navbar from "./components/student/Navbar";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { useAuthContext } from "./context/AuthContext";
import ChunkErrorBoundary from "./components/ChunkErrorBoundary";

// Lazy load all page components for code splitting
const Home = lazy(() => import("./pages/student/Home"));
const CoursesList = lazy(() => import("./pages/student/CoursesList"));
const CourseDetails = lazy(() => import("./pages/student/CourseDetails"));
const MyEnrollments = lazy(() => import("./pages/student/MyEnrollments"));
const Player = lazy(() => import("./pages/student/Player"));
const Loading = lazy(() => import("./components/student/Loading"));
const Educator = lazy(() => import("./pages/educator/Educator"));
const Dashboard = lazy(() => import("./pages/educator/Dashboard"));
const AddCourse = lazy(() => import("./pages/educator/AddCourse"));
const MyCourses = lazy(() => import("./pages/educator/MyCourses"));
const StudentsEnrolled = lazy(
  () => import("./pages/educator/StudentsEnrolled"),
);
const EditCourse = lazy(() => import("./pages/educator/EditCourse"));
const AuthPage = lazy(() => import("./pages/auth/AuthPage"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
const Onboarding = lazy(() => import("./pages/auth/Onboarding"));
const PrivacyPolicy = lazy(() => import("./pages/legal/PrivacyPolicy"));
const Terms = lazy(() => import("./pages/legal/Terms"));

const PageFallback = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="w-10 h-10 border-4 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
  </div>
);

// Redirects signed-out visitors to login, remembering where they came from
const RequireAuth = ({ children }) => {
  const { isLoaded, isSignedIn } = useAuthContext();
  const location = useLocation();
  if (!isLoaded) return <PageFallback />;
  if (!isSignedIn) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  return children;
};

function App() {
  const isEducatorRoute = useMatch("/educator/*");
  // Derive from the location instead of chained useMatch() calls: `a || b`
  // short-circuits, which skips hooks and crashes React with "Rendered fewer
  // hooks than expected" the moment one of them matches.
  const { pathname } = useLocation();
  const isAuthRoute =
    ["/login", "/register", "/forgot-password", "/onboarding"].includes(
      pathname
    ) || pathname.startsWith("/reset-password/");

  return (
    <div className="text-default min-h-screen bg-white text-gray-900">
      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop={false}
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="light"
      />
      {!isEducatorRoute && !isAuthRoute && <Navbar />}
      <ChunkErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPassword />} />
          <Route
            path="/onboarding"
            element={
              <RequireAuth>
                <Onboarding />
              </RequireAuth>
            }
          />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/course-list" element={<CoursesList />} />
          <Route path="/course-list/:input" element={<CoursesList />} />
          <Route path="/course/:id" element={<CourseDetails />} />
          <Route
            path="/my-enrollments"
            element={
              <RequireAuth>
                <MyEnrollments />
              </RequireAuth>
            }
          />
          <Route
            path="/player/:courseId"
            element={
              <RequireAuth>
                <Player />
              </RequireAuth>
            }
          />
          <Route path="/loading/:path" element={<Loading />} />
          <Route
            path="/educator"
            element={
              <RequireAuth>
                <Educator />
              </RequireAuth>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="add-course" element={<AddCourse />} />
            <Route path="my-courses" element={<MyCourses />} />
            <Route path="edit-course/:id" element={<EditCourse />} />
            <Route path="student-enrolled" element={<StudentsEnrolled />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </ChunkErrorBoundary>
    </div>
  );
}

export default App;
