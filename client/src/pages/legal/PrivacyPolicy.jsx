import LegalPage from "./LegalPage";

const PrivacyPolicy = () => (
  <LegalPage title="Privacy Policy" updated="July 4, 2026">
    <section>
      <h2>What we collect</h2>
      <p>
        When you create an Integrals account we store your name, email address,
        and a securely hashed version of your password. As you use the platform
        we also store your course enrollments, lecture progress, ratings,
        AI-chat history, and generated notes so that your learning experience
        follows you across devices.
      </p>
    </section>
    <section>
      <h2>How we use your data</h2>
      <ul>
        <li>To provide the courses, progress tracking, and AI features you use</li>
        <li>To process course purchases through our payment provider (Stripe)</li>
        <li>To send transactional emails such as welcome and password-reset messages</li>
        <li>To help educators see aggregate, non-identifying enrollment analytics</li>
      </ul>
      <p>We do not sell your personal data to third parties.</p>
    </section>
    <section>
      <h2>Payments</h2>
      <p>
        All payments are processed in Indian Rupees (₹) by Stripe. Your card
        details never touch our servers; we only receive a confirmation of the
        completed payment.
      </p>
    </section>
    <section>
      <h2>Data retention & deletion</h2>
      <p>
        Your data is retained while your account is active. To request deletion
        of your account and associated data, contact us at{" "}
        <a href="mailto:support@integrals.app" className="text-blue-600 hover:underline">
          support@integrals.app
        </a>
        .
      </p>
    </section>
    <section>
      <h2>Security</h2>
      <p>
        Passwords are hashed with bcrypt, sessions use short-lived signed
        tokens, and all traffic is served over HTTPS. Password-reset links are
        single-use and expire after 30 minutes.
      </p>
    </section>
  </LegalPage>
);

export default PrivacyPolicy;
