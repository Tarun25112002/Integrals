import { createContext, useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import humanizeDuration from "humanize-duration";
import { toast } from "react-toastify";
import axios from "axios";
import { useAuthContext } from "./AuthContext";

// eslint-disable-next-line react-refresh/only-export-components
export const AppContext = createContext();

export const AppContextProvider = (props) => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const navigate = useNavigate();
  const { getToken, isSignedIn } = useAuthContext();
  const currency = import.meta.env.VITE_CURRENCY;
  const [allCourses, setAllCourses] = useState([]);
  const [isEducator, setIsEducator] = useState(false);
  const [enrolledCourses, setEnrolledCourses] = useState([]);
  const [userData, setUserData] = useState(null);

  const fetchAllCourses = useCallback(async () => {
    try {
      const { data } = await axios.get(backendUrl + "/api/course/all");
      if (data.success) {
        setAllCourses(data.courses);
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      toast.error(
        error.response?.data?.message ||
          "Could not load courses. Is the server running?"
      );
    }
  }, [backendUrl]);

  const fetchUserData = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get(backendUrl + "/api/user/data", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (data.success) {
        const fetched = data.user ?? data.data;
        setUserData(fetched);
        setIsEducator(fetched?.role === "educator");
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      if (error.response?.status !== 401) {
        toast.error(error.response?.data?.message || error.message);
      }
    }
  }, [backendUrl, getToken]);

  // Indian-locale money formatting, e.g. 1299 -> "₹1,299", 1299.5 -> "₹1,299.50".
  // Drops the paise when the amount is a whole number so prices read cleanly.
  const formatPrice = (amount) => {
    const value = Number(amount) || 0;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value);
  };

  const calculateRating = (course) => {
    if (!Array.isArray(course.courseRatings) || course.courseRatings.length === 0) {
      return 0;
    }
    let totalRating = 0;
    course.courseRatings.forEach((rating) => {
      totalRating += rating.rating;
    });
    // One decimal, e.g. 4.5 - Math.floor would unfairly show 4.9 as 4
    return Math.round((totalRating / course.courseRatings.length) * 10) / 10;
  };

  const calculateChapterTime = (chapter) => {
    let time = 0;
    chapter.chapterContent.map((lecture) => (time += lecture.lectureDuration));
    return humanizeDuration(time * 60 * 1000, { units: ["h", "m"], round: true });
  };

  const calculateCourseDuration = (course) => {
    let time = 0;
    course.courseContent.map((chapter) =>
      chapter.chapterContent.map(
        (lecture) => (time += lecture.lectureDuration),
      ),
    );
    return humanizeDuration(time * 60 * 1000, { units: ["h", "m"], round: true });
  };

  const calculateNoOfLectures = (course) => {
    let totalLectures = 0;
    if (!course || !Array.isArray(course.courseContent)) return totalLectures;
    course.courseContent.forEach((chapter) => {
      if (Array.isArray(chapter.chapterContent)) {
        totalLectures += chapter.chapterContent.length;
      }
    });
    return totalLectures;
  };

  const fetchUserEnrolledCourses = useCallback(async () => {
    try {
      const token = await getToken();
      const { data } = await axios.get(
        backendUrl + "/api/user/enrolled-courses",
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );
      if (data.success) {
        setEnrolledCourses([...data.enrolledCourses].reverse());
      } else {
        toast.error(data.message);
      }
    } catch (error) {
      if (error.response?.status !== 401) {
        toast.error(error.response?.data?.message || error.message);
      }
    }
  }, [backendUrl, getToken]);

  useEffect(() => {
    fetchAllCourses();
  }, [fetchAllCourses]);

  useEffect(() => {
    if (isSignedIn) {
      fetchUserData();
      fetchUserEnrolledCourses();
    } else {
      setUserData(null);
      setIsEducator(false);
      setEnrolledCourses([]);
    }
  }, [isSignedIn, fetchUserData, fetchUserEnrolledCourses]);

  const value = {
    currency,
    formatPrice,
    allCourses,
    navigate,
    calculateRating,
    isEducator,
    setIsEducator,
    calculateChapterTime,
    calculateCourseDuration,
    calculateNoOfLectures,
    enrolledCourses,
    fetchUserEnrolledCourses,
    userData,
    setUserData,
    getToken,
    fetchAllCourses,
    fetchUserData,
    backendUrl,
  };

  return (
    <AppContext.Provider value={value}>{props.children}</AppContext.Provider>
  );
};
