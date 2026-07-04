import { Link } from "react-router-dom";
import { assets } from "../../assets/assets";

// Slim footer for the educator workspace - the marketing footer lives on
// the student-facing pages.
const Footer = () => {
  return (
    <footer className="border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Link to="/">
            <img src={assets.logo} alt="Integrals" className="w-24" />
          </Link>
          <span className="hidden sm:inline text-gray-300 dark:text-gray-600">|</span>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            © {new Date().getFullYear()} Integrals. All rights reserved.
          </p>
        </div>
        <div className="flex items-center gap-5 text-sm text-gray-500 dark:text-gray-400">
          <Link to="/" className="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">
            Student site
          </Link>
          <Link to="/privacy" className="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-gray-800 dark:hover:text-gray-200 transition-colors">
            Terms
          </Link>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
