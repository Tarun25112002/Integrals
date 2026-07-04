import { useContext } from "react";
import { AppContext } from "../../context/AppContext";
import { Link } from "react-router-dom";
import Rating from "./Rating";

const CourseCard = ({ course }) => {
  const { formatPrice, calculateRating } = useContext(AppContext);

  if (!course) return null;

  const thumbnail =
    course.courseThumbnail ||
    "https://via.placeholder.com/400x300?text=No+Image";
  const ratings = course.courseRatings || [];
  const discount = course.discount || 0;
  const price = course.coursePrice || 0;
  const finalPrice = price - (discount * price) / 100;
  const educatorName = course.educator?.name || "Unknown Educator";

  return (
    <Link
      to={`/course/${course._id}`}
      onClick={() => window.scrollTo(0, 0)}
      className="bg-white dark:bg-gray-800 rounded-xl shadow-md overflow-hidden hover:shadow-lg hover:bg-blue-50 dark:hover:bg-gray-700 transform hover:scale-105 transition-all duration-300"
    >
      <img
        src={thumbnail}
        alt="course thumbnail"
        loading="lazy"
        className="w-full h-48 object-cover"
        onError={(e) => {
          e.target.src = "https://via.placeholder.com/400x300?text=Image+Error";
        }}
      />
      <div className="p-4">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-2">
          {course.courseTitle}
        </h3>
        <p className="text-gray-600 dark:text-gray-400 text-sm mb-3">{educatorName}</p>

        <div className="flex items-center justify-between mb-3">
          <Rating rating={calculateRating(course)} size="small" />
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {ratings.length} {ratings.length === 1 ? "rating" : "ratings"}
          </p>
        </div>
        <p className="text-lg font-bold text-blue-600 dark:text-blue-400">
          {formatPrice(finalPrice)}
        </p>
      </div>
    </Link>
  );
};

export default CourseCard;
