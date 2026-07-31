// api/send-otp.js — Free Production Serverless Endpoint (Vercel / Netlify)
// Keeps Fast2SMS API Key 100% secret on the server side in production.

export default async function handler(req, res) {
  // Support CORS for client requests
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const { phone, otp } = req.query;
  const cleanPhone = String(phone || "").replace(/\D/g, "").slice(-10);

  if (cleanPhone.length !== 10 || !otp) {
    return res.status(400).json({ return: false, message: "Valid 10-digit phone number and OTP are required." });
  }

  const apiKey = process.env.FAST2SMS_API_KEY || process.env.VITE_FAST2SMS_API_KEY;
  if (!apiKey) {
    return res.status(200).json({ return: false, demoMode: true, message: "FAST2SMS_API_KEY environment variable is not set on server." });
  }

  try {
    const message = `${otp} is your Kavala login code. Do not share this with anyone.`;
    const fast2smsUrl = `https://www.fast2sms.com/dev/bulkV2?route=q&message=${encodeURIComponent(message)}&numbers=${cleanPhone}`;

    const response = await fetch(fast2smsUrl, {
      method: "GET",
      headers: {
        "Authorization": apiKey
      }
    });

    const data = await response.json();
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ return: false, message: error.message || "Failed to send SMS" });
  }
}
