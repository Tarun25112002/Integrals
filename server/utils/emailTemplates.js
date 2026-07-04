// Responsive HTML email templates. Kept table-based with inline styles for
// maximum email-client compatibility (Gmail, Outlook, Apple Mail).

const baseLayout = (title, bodyHtml) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#1d4ed8,#0ea5e9);padding:28px 40px;">
              <span style="color:#ffffff;font-size:22px;font-weight:700;letter-spacing:0.5px;">Integrals</span>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 40px;color:#0f172a;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:24px 40px;background:#f8fafc;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:12px;color:#64748b;line-height:1.6;">
                You are receiving this email because of activity on your Integrals account.<br />
                &copy; ${new Date().getFullYear()} Integrals. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const button = (href, label) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0;">
    <tr>
      <td style="border-radius:10px;background:linear-gradient(135deg,#2563eb,#0ea5e9);">
        <a href="${href}" target="_blank"
           style="display:inline-block;padding:14px 32px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:10px;">
          ${label}
        </a>
      </td>
    </tr>
  </table>`;

export const welcomeEmail = ({ name, clientUrl }) => ({
  subject: "Welcome to Integrals — your courses are waiting",
  // Use a dedicated EmailJS template if configured, else the default one.
  templateId:
    process.env.EMAILJS_TEMPLATE_ID_WELCOME || process.env.EMAILJS_TEMPLATE_ID,
  // Discrete variables for a template designed in the EmailJS editor.
  params: {
    name,
    action_url: `${clientUrl}/course-list`,
  },
  text: `Hi ${name}, welcome to Integrals! Browse courses at ${clientUrl}/course-list`,
  html: baseLayout(
    "Welcome to Integrals",
    `
    <h1 style="margin:0 0 12px;font-size:24px;font-weight:700;">Welcome aboard, ${name}! 🎉</h1>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.7;color:#334155;">
      Your Integrals account is ready. Here is what you can do right away:
    </p>
    <ul style="margin:16px 0;padding-left:20px;font-size:15px;line-height:1.9;color:#334155;">
      <li>Explore the full course catalog and enroll in seconds</li>
      <li>Ask the built-in AI tutor questions on any lecture</li>
      <li>Generate structured revision notes from lecture transcripts</li>
      <li>Track your progress across every device</li>
    </ul>
    ${button(`${clientUrl}/course-list`, "Browse courses")}
    <p style="margin:0;font-size:14px;color:#64748b;">
      Happy learning,<br />The Integrals team
    </p>`
  ),
});

export const passwordResetEmail = ({ name, resetUrl, expiresMinutes }) => ({
  subject: "Reset your Integrals password",
  // Use a dedicated EmailJS template if configured, else the default one.
  templateId:
    process.env.EMAILJS_TEMPLATE_ID_RESET || process.env.EMAILJS_TEMPLATE_ID,
  // Discrete variables for a template designed in the EmailJS editor.
  params: {
    name,
    reset_url: resetUrl,
    expires_minutes: String(expiresMinutes),
  },
  text: `Hi ${name}, reset your password here (valid ${expiresMinutes} minutes): ${resetUrl}`,
  html: baseLayout(
    "Reset your password",
    `
    <h1 style="margin:0 0 12px;font-size:24px;font-weight:700;">Password reset requested</h1>
    <p style="margin:0 0 8px;font-size:15px;line-height:1.7;color:#334155;">
      Hi ${name}, we received a request to reset the password for your Integrals account.
      Click the button below to choose a new one.
    </p>
    ${button(resetUrl, "Reset password")}
    <p style="margin:0 0 16px;font-size:14px;line-height:1.7;color:#64748b;">
      This link is valid for <strong>${expiresMinutes} minutes</strong> and can be used once.
      If the button does not work, copy this link into your browser:<br />
      <a href="${resetUrl}" style="color:#2563eb;word-break:break-all;">${resetUrl}</a>
    </p>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#64748b;">
      If you did not request this, you can safely ignore this email — your password will not change.
    </p>`
  ),
});
