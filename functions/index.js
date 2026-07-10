const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { logger } = require("firebase-functions");
const admin = require("firebase-admin");

admin.initializeApp();

/**
 * Cloud Function triggered on any profile document update.
 * Detects when a volunteer submits an application (status transitions to 'pending')
 * and alerts the admin stack.
 */
exports.onVolunteerSubmitNotification = onDocumentUpdated("profiles/{userId}", async (event) => {
  const oldData = event.data.before ? event.data.before.data() : {};
  const newData = event.data.after ? event.data.after.data() : {};

  // Check if status transitioned to 'pending' from a non-pending state
  const isVolunteer = newData.role === "VOLUNTEER";
  const becamePending = newData.status === "pending" && (!oldData || oldData.status !== "pending");

  if (isVolunteer && becamePending) {
    const fullName = newData.full_name || "Anonymous Volunteer";
    const phone = newData.phone || "No phone linked";
    const submittedAt = newData.submittedAt || new Date().toISOString();

    logger.info(`🚨 New Volunteer Application submitted! Name: ${fullName}, Phone: ${phone}`);

    // Integration Example: Alerting via a Slack incoming webhook.
    // To configure, set process.env.SLACK_WEBHOOK_URL or use Firebase Secrets Manager.
    const slackUrl = process.env.SLACK_WEBHOOK_URL;
    if (slackUrl) {
      try {
        const response = await fetch(slackUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: `🛵 *New Kavala Volunteer Application!*\n*Name:* ${fullName}\n*Phone:* ${phone}\n*Submitted At:* ${submittedAt}\n*Review Here:* http://localhost:5173/`
          })
        });
        if (!response.ok) {
          logger.error(`Slack alert failed with status: ${response.status}`);
        }
      } catch (err) {
        logger.error("Error sending Slack alert:", err);
      }
    }
  }
});
