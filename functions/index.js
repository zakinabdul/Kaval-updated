const { onDocumentUpdated } = require("firebase-functions/v2/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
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

/**
 * Fast2SMS Cloud Function: Send OTP via Quick SMS route (route=q)
 */
exports.sendOtp = onCall({ cors: true }, async (request) => {
  const phone = String(request.data.phone || "").replace(/\D/g, "").slice(-10);
  if (phone.length !== 10) {
    throw new HttpsError("invalid-argument", "Please enter a valid 10-digit mobile number.");
  }

  // Generate 6-digit OTP
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000; // Valid for 10 minutes

  // Store in Firestore otp_verifications collection
  await admin.firestore().collection("otp_verifications").doc(phone).set({
    otp,
    expiresAt,
    createdAt: new Date().toISOString(),
    attempts: 0
  });

  const apiKey = process.env.FAST2SMS_API_KEY;
  if (!apiKey) {
    logger.warn(`FAST2SMS_API_KEY environment variable is not set. Demo mode OTP for ${phone} is: ${otp}`);
    return { success: true, demoMode: true, message: "OTP sent successfully (Demo Mode)" };
  }

  try {
    const message = `${otp} is your Kavala login code. Do not share this with anyone.`;
    const fast2smsUrl = `https://www.fast2sms.com/dev/bulkV2?route=q&message=${encodeURIComponent(message)}&numbers=${phone}`;
    
    const response = await fetch(fast2smsUrl, {
      method: "GET",
      headers: {
        "Authorization": apiKey
      }
    });

    const result = await response.json();
    if (!result.return) {
      logger.error("Fast2SMS API error response:", result);
      throw new HttpsError("internal", result.message || "Failed to send SMS via Fast2SMS");
    }

    logger.info(`OTP successfully dispatched via Fast2SMS to ${phone}`);
    return { success: true, message: "OTP sent successfully" };
  } catch (error) {
    logger.error("Error in sendOtp Fast2SMS request:", error);
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", error.message || "Error sending OTP SMS");
  }
});

/**
 * Fast2SMS Cloud Function: Verify OTP and return Firebase Custom Auth Token
 */
exports.verifyOtp = onCall({ cors: true }, async (request) => {
  const phone = String(request.data.phone || "").replace(/\D/g, "").slice(-10);
  const userOtp = String(request.data.otp || "").trim();

  if (phone.length !== 10 || !userOtp) {
    throw new HttpsError("invalid-argument", "Phone number and OTP code are required.");
  }

  const docRef = admin.firestore().collection("otp_verifications").doc(phone);
  const snap = await docRef.get();

  if (!snap.exists) {
    throw new HttpsError("not-found", "No OTP request found for this number. Please request a new OTP.");
  }

  const data = snap.data();
  if (Date.now() > data.expiresAt) {
    await docRef.delete();
    throw new HttpsError("deadline-exceeded", "OTP has expired. Please request a new OTP.");
  }

  if (data.otp !== userOtp) {
    await docRef.update({ attempts: (data.attempts || 0) + 1 });
    throw new HttpsError("invalid-argument", "Invalid OTP code. Please try again.");
  }

  // OTP verified successfully - clear token doc
  await docRef.delete();

  // Create Firebase Custom Token for user UID phone_<cleanPhone>
  const uid = `phone_${phone}`;
  try {
    const customToken = await admin.auth().createCustomToken(uid, { phone: `+91${phone}` });
    return { success: true, customToken };
  } catch (err) {
    logger.error("Error creating Firebase Custom Token:", err);
    throw new HttpsError("internal", "Failed to generate authentication token.");
  }
});

