import { useEffect, useState } from "react";
import axios from "axios";
import { assets } from "../../assets/assets";

// Shows real learner reviews pulled from the backend. Renders nothing until
// the platform has at least one written review.
const TestimonialsSection = () => {
  const [testimonials, setTestimonials] = useState([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    axios
      .get(`${import.meta.env.VITE_BACKEND_URL}/api/course/testimonials`)
      .then(({ data }) => {
        if (!cancelled && data.success) setTestimonials(data.testimonials);
      })
      .catch(() => {
        // Section is optional - fail silently
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loaded || testimonials.length === 0) return null;

  return (
    <div className="pb-16 px-6 md:px-0 max-w-6xl mx-auto">
      <div className="text-center">
        <h2 className="text-3xl md:text-4xl font-semibold text-gray-900 dark:text-gray-100">
          What learners say
        </h2>
        <p className="md:text-base text-gray-500 dark:text-gray-400 mt-3">
          Real reviews from students enrolled in our courses.
        </p>
      </div>

      <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8">
        {testimonials.map((testimonial) => (
          <div
            key={testimonial._id}
            className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-md transition-shadow duration-300 h-full flex flex-col justify-between text-left"
          >
            <div className="p-6">
              <div
                className="flex items-center gap-2"
                aria-label={`Rating: ${testimonial.rating} out of 5`}
              >
                {[...Array(5)].map((_, i) => (
                  <img
                    className="h-5 w-5"
                    key={i}
                    src={i < testimonial.rating ? assets.star : assets.star_blank}
                    alt={i < testimonial.rating ? "filled star" : "empty star"}
                  />
                ))}
              </div>
              <p className="text-gray-600 dark:text-gray-300 mt-4 leading-relaxed">
                "{testimonial.feedback}"
              </p>
            </div>

            <div className="px-6 pb-6 flex items-center gap-3">
              <img
                className="h-12 w-12 rounded-full object-cover bg-gray-100 dark:bg-gray-700"
                src={testimonial.image}
                alt={testimonial.name}
                loading="lazy"
              />
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  {testimonial.name}
                </h3>
                {testimonial.courseTitle && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Learner · {testimonial.courseTitle}
                  </p>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default TestimonialsSection;
