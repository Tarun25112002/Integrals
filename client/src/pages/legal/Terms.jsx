import LegalPage from "./LegalPage";

const Terms = () => (
  <LegalPage title="Terms of Service" updated="July 4, 2026">
    <section>
      <h2>Your account</h2>
      <p>
        You are responsible for keeping your login credentials secure and for
        all activity that happens under your account. You must provide accurate
        information when registering and be at least 13 years old to use
        Integrals.
      </p>
    </section>
    <section>
      <h2>Purchases & refunds</h2>
      <p>
        Course prices are listed in Indian Rupees (₹) and charged at checkout
        via Stripe. Once you have accessed course content, purchases are
        non-refundable except where required by law. Free (₹0) courses can be
        enrolled in without payment.
      </p>
    </section>
    <section>
      <h2>Course content & licenses</h2>
      <p>
        Enrolling in a course grants you a personal, non-transferable license
        to view its content for your own learning. You may not redistribute,
        resell, or publicly share course videos, documents, or AI-generated
        notes.
      </p>
    </section>
    <section>
      <h2>Educator responsibilities</h2>
      <p>
        Educators must own or hold the rights to all content they publish, and
        keep pricing and course descriptions accurate. Integrals may remove
        content that infringes copyright or violates these terms.
      </p>
    </section>
    <section>
      <h2>AI features</h2>
      <p>
        AI chat answers and generated notes are produced automatically from
        course material and may contain mistakes. They are a study aid, not a
        substitute for the course content itself.
      </p>
    </section>
    <section>
      <h2>Contact</h2>
      <p>
        Questions about these terms? Reach us at{" "}
        <a href="mailto:support@integrals.app" className="text-blue-600 hover:underline">
          support@integrals.app
        </a>
        .
      </p>
    </section>
  </LegalPage>
);

export default Terms;
