import { useEffect, useRef, useState, useContext } from "react";
import { useNavigate } from "react-router-dom";
import uniqid from "uniqid";
import Quill from "quill";
import "quill/dist/quill.snow.css";
import { assets } from "../../assets/assets";
import axios from "axios";
import { AppContext } from "../../context/AppContext";
import { toast } from "react-toastify";

const STEPS = [
  { key: "meta", label: "Course Meta", hint: "Title, description & thumbnail" },
  { key: "pricing", label: "Pricing", hint: "Price, discount & free tier" },
  { key: "curriculum", label: "Curriculum", hint: "Chapters & lectures" },
];

const AddCourse = () => {
  const { backendUrl, getToken, formatPrice } = useContext(AppContext);
  const navigate = useNavigate();
  const quillRef = useRef(null);
  const editorRef = useRef(null);

  const [currentStep, setCurrentStep] = useState(0);

  // Step 1 — meta
  const [courseTitle, setCourseTitle] = useState("");
  const [category, setCategory] = useState("");
  const [image, setImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);

  // Step 2 — pricing
  const [isFree, setIsFree] = useState(false);
  const [coursePrice, setCoursePrice] = useState("");
  const [discount, setDiscount] = useState("");

  // Step 3 — curriculum
  const [chapters, setChapters] = useState([]);
  const [showPopup, setShowPopup] = useState(false);
  const [currentChapterId, setCurrentChapterId] = useState(null);
  const [lectureDetails, setLectureDetails] = useState({
    lectureTitle: "",
    lectureDuration: "",
    lectureUrl: "",
    isPreviewFree: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quill stays mounted for the life of the component (the meta panel is only
  // visually hidden between steps, never unmounted) so the editor keeps its
  // content as the educator moves back and forth through the wizard.
  useEffect(() => {
    if (!quillRef.current && editorRef.current) {
      quillRef.current = new Quill(editorRef.current, {
        theme: "snow",
        placeholder: "Write course description here...",
        modules: {
          toolbar: [
            [{ header: [1, 2, 3, false] }],
            ["bold", "italic", "underline"],
            [{ list: "ordered" }, { list: "bullet" }],
            ["link"],
            ["clean"],
          ],
        },
      });
    }
  }, []);

  // Close the lecture modal with Escape for accessibility.
  useEffect(() => {
    if (!showPopup) return;
    const onKey = (e) => {
      if (e.key === "Escape") closeLecturePopup();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showPopup]);

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const addChapter = () => {
    setChapters([
      ...chapters,
      { id: uniqid(), chapterTitle: "", lectures: [] },
    ]);
  };

  const updateChapterTitle = (id, title) => {
    setChapters(
      chapters.map((ch) => (ch.id === id ? { ...ch, chapterTitle: title } : ch))
    );
  };

  const deleteChapter = (id) => {
    setChapters(chapters.filter((ch) => ch.id !== id));
  };

  const openLecturePopup = (chapterId) => {
    setCurrentChapterId(chapterId);
    setShowPopup(true);
  };

  const closeLecturePopup = () => {
    setShowPopup(false);
    setCurrentChapterId(null);
    setLectureDetails({
      lectureTitle: "",
      lectureDuration: "",
      lectureUrl: "",
      isPreviewFree: false,
    });
  };

  const addLecture = () => {
    if (!lectureDetails.lectureTitle?.trim() || !lectureDetails.lectureUrl?.trim()) {
      toast.error("Please fill all lecture details");
      return;
    }

    const newLecture = {
      id: uniqid(),
      lectureTitle: lectureDetails.lectureTitle.trim(),
      lectureDuration: Number(lectureDetails.lectureDuration) || 0,
      lectureUrl: lectureDetails.lectureUrl.trim(),
      isPreviewFree: Boolean(lectureDetails.isPreviewFree),
    };

    setChapters(
      chapters.map((ch) =>
        ch.id === currentChapterId
          ? { ...ch, lectures: [...ch.lectures, newLecture] }
          : ch
      )
    );
    closeLecturePopup();
  };

  const deleteLecture = (chapterId, lectureId) => {
    setChapters(
      chapters.map((ch) =>
        ch.id === chapterId
          ? { ...ch, lectures: ch.lectures.filter((l) => l.id !== lectureId) }
          : ch
      )
    );
  };

  // Per-step validation. Returns true when the step is complete enough to
  // advance; surfaces the first problem via a toast otherwise.
  const validateStep = (step) => {
    if (step === 0) {
      if (!courseTitle.trim()) {
        toast.error("Course title is required");
        return false;
      }
      if (!quillRef.current?.getText?.().trim()) {
        toast.error("Course description is required");
        return false;
      }
      if (!image) {
        toast.error("Course thumbnail is required");
        return false;
      }
      return true;
    }
    if (step === 1) {
      if (!isFree && (!coursePrice || Number(coursePrice) <= 0)) {
        toast.error("Enter a valid price or mark the course as free");
        return false;
      }
      return true;
    }
    if (step === 2) {
      if (chapters.length === 0) {
        toast.error("Add at least one chapter");
        return false;
      }
      if (chapters.some((ch) => ch.lectures.length === 0)) {
        toast.error("Each chapter must have at least one lecture");
        return false;
      }
      return true;
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(currentStep)) return;
    setCurrentStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const goBack = () => setCurrentStep((s) => Math.max(s - 1, 0));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    // Enter key on an earlier step should advance, not submit the whole form.
    if (currentStep < STEPS.length - 1) {
      goNext();
      return;
    }

    // Final gate: re-run every step's validation before hitting the API.
    for (let step = 0; step < STEPS.length; step++) {
      if (!validateStep(step)) {
        setCurrentStep(step);
        return;
      }
    }

    setIsSubmitting(true);

    const courseContent = chapters.map((ch, chIdx) => ({
      chapterId: ch.id,
      chapterOrder: chIdx + 1,
      chapterTitle: ch.chapterTitle?.trim() || `Chapter ${chIdx + 1}`,
      chapterContent: (ch.lectures || []).map((l, lIdx) => ({
        lectureId: l.id,
        lectureTitle: l.lectureTitle?.trim() || `Lecture ${lIdx + 1}`,
        lectureDuration: Number(l.lectureDuration) || 0,
        lectureUrl: l.lectureUrl?.trim() || "",
        isPreviewFree: Boolean(l.isPreviewFree),
        lectureOrder: lIdx + 1,
      })),
    }));

    try {
      const token = await getToken();
      const formData = new FormData();
      formData.append("image", image);
      formData.append(
        "courseData",
        JSON.stringify({
          courseTitle: courseTitle.trim(),
          courseDescription: quillRef.current.root.innerHTML,
          isFree,
          coursePrice: isFree ? 0 : Number(coursePrice),
          discount: isFree ? 0 : Math.min(Math.max(Number(discount) || 0, 0), 100),
          courseContent,
        })
      );

      const { data } = await axios.post(
        `${backendUrl}/api/educator/add-course`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        }
      );

      if (data.success) {
        toast.success("Course created successfully!");
        navigate("/educator/my-courses");
      } else {
        toast.error(data.message || "Failed to create course");
      }
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLastStep = currentStep === STEPS.length - 1;

  return (
    <div className="max-w-5xl mx-auto pb-8">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-gray-900 mb-1">
          Create New Course
        </h1>
        <p className="text-sm text-gray-500">
          Complete each step to publish your course
        </p>
      </div>

      {/* Step progress indicator */}
      <div className="mb-8">
        <div className="flex items-center">
          {STEPS.map((step, idx) => {
            const isDone = idx < currentStep;
            const isActive = idx === currentStep;
            return (
              <div key={step.key} className="flex items-center flex-1 last:flex-none">
                <button
                  type="button"
                  onClick={() => idx < currentStep && setCurrentStep(idx)}
                  className={`flex items-center gap-3 text-left ${
                    idx < currentStep ? "cursor-pointer" : "cursor-default"
                  }`}
                >
                  <span
                    className={`flex items-center justify-center w-9 h-9 rounded-full text-sm font-semibold transition-colors ${
                      isActive
                        ? "bg-blue-600 text-white"
                        : isDone
                          ? "bg-blue-100 text-blue-700"
                          : "bg-gray-100 text-gray-400"
                    }`}
                  >
                    {isDone ? "✓" : idx + 1}
                  </span>
                  <span className="hidden sm:block">
                    <span
                      className={`block text-sm font-medium ${
                        isActive ? "text-gray-900" : "text-gray-500"
                      }`}
                    >
                      {step.label}
                    </span>
                    <span className="block text-xs text-gray-400">
                      {step.hint}
                    </span>
                  </span>
                </button>
                {idx < STEPS.length - 1 && (
                  <div
                    className={`flex-1 h-0.5 mx-3 rounded ${
                      idx < currentStep ? "bg-blue-500" : "bg-gray-200"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* STEP 1 — Course Meta (kept mounted, hidden when inactive) */}
        <div
          className={`bg-white border border-gray-200 rounded-lg p-6 ${
            currentStep === 0 ? "" : "hidden"
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Basic Information
          </h2>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Course Title *
              </label>
              <input
                type="text"
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="Enter course title"
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Course Description *
              </label>
              <div
                ref={editorRef}
                className="bg-white border border-gray-300 rounded-lg min-h-[200px]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              >
                <option value="">Select category</option>
                <option value="Programming">Programming</option>
                <option value="Design">Design</option>
                <option value="Business">Business</option>
                <option value="Marketing">Marketing</option>
                <option value="Data Science">Data Science</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Course Thumbnail *
              </label>
              <div className="flex items-center gap-4">
                {imagePreview ? (
                  <div className="relative">
                    <img
                      src={imagePreview}
                      alt="Preview"
                      className="w-32 h-24 object-cover rounded-lg border border-gray-300"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setImage(null);
                        setImagePreview(null);
                      }}
                      className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center hover:bg-red-600"
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <label
                    htmlFor="thumbnailImage"
                    className="flex flex-col items-center justify-center w-32 h-24 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-blue-500 transition-colors"
                  >
                    <img
                      src={assets.file_upload_icon}
                      alt="Upload"
                      className="w-8 h-8 mb-1"
                    />
                    <span className="text-xs text-gray-500">Upload</span>
                  </label>
                )}
                <input
                  type="file"
                  id="thumbnailImage"
                  onChange={handleImageChange}
                  accept="image/*"
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </div>

        {/* STEP 2 — Pricing Configuration */}
        <div
          className={`bg-white border border-gray-200 rounded-lg p-6 ${
            currentStep === 1 ? "" : "hidden"
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Pricing Configuration
          </h2>

          <div className="space-y-5">
            {/* Free tier toggle */}
            <label className="flex items-center justify-between gap-4 p-4 border border-gray-200 rounded-lg cursor-pointer hover:border-blue-300 transition-colors">
              <span>
                <span className="block text-sm font-medium text-gray-900">
                  List this course for Free
                </span>
                <span className="block text-xs text-gray-500 mt-0.5">
                  Students enroll instantly at ₹0 — checkout skips payment
                  entirely.
                </span>
              </span>
              <span className="relative inline-flex items-center">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={isFree}
                  onChange={(e) => setIsFree(e.target.checked)}
                />
                <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-blue-600 transition-colors"></span>
                <span className="absolute left-0.5 top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform peer-checked:translate-x-5"></span>
              </span>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Price (₹) {!isFree && "*"}
                </label>
                <input
                  type="number"
                  value={isFree ? 0 : coursePrice}
                  onChange={(e) => setCoursePrice(e.target.value)}
                  placeholder="0"
                  min="0"
                  step="0.01"
                  disabled={isFree}
                  className={`w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none ${
                    isFree ? "bg-gray-100 text-gray-400 cursor-not-allowed" : ""
                  }`}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Discount (%)
                </label>
                <input
                  type="number"
                  value={isFree ? 0 : discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  placeholder="0"
                  min="0"
                  max="100"
                  disabled={isFree}
                  className={`w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none ${
                    isFree ? "bg-gray-100 text-gray-400 cursor-not-allowed" : ""
                  }`}
                />
              </div>
            </div>

            {/* Live price summary */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 flex items-center justify-between">
              <span className="text-sm text-gray-600">Students will pay</span>
              <span className="text-xl font-semibold text-gray-900">
                {isFree
                  ? "Free"
                  : formatPrice(
                      Math.max(
                        Number(coursePrice || 0) -
                          (Math.min(
                            Math.max(Number(discount) || 0, 0),
                            100
                          ) *
                            Number(coursePrice || 0)) /
                            100,
                        0
                      )
                    )}
              </span>
            </div>
          </div>
        </div>

        {/* STEP 3 — Curriculum Builder */}
        <div
          className={`bg-white border border-gray-200 rounded-lg p-6 ${
            currentStep === 2 ? "" : "hidden"
          }`}
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-gray-900">
              Curriculum Builder
            </h2>
            <button
              type="button"
              onClick={addChapter}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              + Add Chapter
            </button>
          </div>

          {chapters.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              No chapters added yet. Click "Add Chapter" to get started.
            </div>
          ) : (
            <div className="space-y-4">
              {chapters.map((chapter, chIndex) => (
                <div
                  key={chapter.id}
                  className="border border-gray-200 rounded-lg p-4"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-sm font-medium text-gray-500">
                      Chapter {chIndex + 1}
                    </span>
                    <input
                      type="text"
                      value={chapter.chapterTitle}
                      onChange={(e) =>
                        updateChapterTitle(chapter.id, e.target.value)
                      }
                      placeholder="Chapter title"
                      className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => openLecturePopup(chapter.id)}
                      className="px-3 py-2 bg-green-600 hover:bg-green-700 text-white text-sm rounded-lg transition-colors"
                    >
                      + Lecture
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteChapter(chapter.id)}
                      className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-sm rounded-lg transition-colors"
                    >
                      Delete
                    </button>
                  </div>

                  {chapter.lectures.length > 0 && (
                    <div className="ml-6 space-y-2">
                      {chapter.lectures.map((lecture, lIndex) => (
                        <div
                          key={lecture.id}
                          className="flex items-center justify-between bg-gray-50 p-3 rounded-lg"
                        >
                          <div className="flex-1">
                            <p className="text-sm font-medium text-gray-900">
                              {lIndex + 1}. {lecture.lectureTitle}
                            </p>
                            <p className="text-xs text-gray-500">
                              Duration: {lecture.lectureDuration} min
                              {lecture.isPreviewFree && (
                                <span className="ml-2 text-green-600">
                                  • Free Preview
                                </span>
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              deleteLecture(chapter.id, lecture.id)
                            }
                            className="text-red-600 hover:text-red-700 text-sm"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Wizard navigation */}
        <div className="flex justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              currentStep === 0 ? navigate("/educator/my-courses") : goBack()
            }
            className="px-6 py-2.5 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
          >
            {currentStep === 0 ? "Cancel" : "Back"}
          </button>

          {isLastStep ? (
            <button
              type="submit"
              disabled={isSubmitting}
              className={`px-6 py-2.5 rounded-lg transition-colors ${
                isSubmitting
                  ? "bg-blue-400 cursor-not-allowed text-white"
                  : "bg-blue-600 hover:bg-blue-700 text-white"
              }`}
            >
              {isSubmitting ? "Creating..." : "Create Course"}
            </button>
          ) : (
            <button
              type="button"
              onClick={goNext}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
            >
              Next
            </button>
          )}
        </div>
      </form>

      {/* Add Lecture modal — soft blurred overlay, not a hard black mask */}
      {showPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm"
          onClick={closeLecturePopup}
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-lecture-title"
        >
          <div
            className="bg-white rounded-2xl shadow-2xl ring-1 ring-black/5 p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3
                id="add-lecture-title"
                className="text-lg font-semibold text-gray-900"
              >
                Add Lecture
              </h3>
              <button
                type="button"
                onClick={closeLecturePopup}
                aria-label="Close"
                className="w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Lecture Title
                </label>
                <input
                  type="text"
                  value={lectureDetails.lectureTitle}
                  onChange={(e) =>
                    setLectureDetails({
                      ...lectureDetails,
                      lectureTitle: e.target.value,
                    })
                  }
                  placeholder="Enter lecture title"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Duration (minutes)
                </label>
                <input
                  type="number"
                  value={lectureDetails.lectureDuration}
                  onChange={(e) =>
                    setLectureDetails({
                      ...lectureDetails,
                      lectureDuration: e.target.value,
                    })
                  }
                  placeholder="0"
                  min="0"
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Video URL
                </label>
                <input
                  type="url"
                  value={lectureDetails.lectureUrl}
                  onChange={(e) =>
                    setLectureDetails({
                      ...lectureDetails,
                      lectureUrl: e.target.value,
                    })
                  }
                  placeholder="https://..."
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
              </div>

              <div className="flex items-center">
                <input
                  type="checkbox"
                  id="previewFree"
                  checked={lectureDetails.isPreviewFree}
                  onChange={(e) =>
                    setLectureDetails({
                      ...lectureDetails,
                      isPreviewFree: e.target.checked,
                    })
                  }
                  className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                />
                <label
                  htmlFor="previewFree"
                  className="ml-2 text-sm text-gray-700"
                >
                  Free preview
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={closeLecturePopup}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={addLecture}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
              >
                Add Lecture
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AddCourse;
