const { checkIndianMobile } = require("../../lib/phone");
const { sendMail } = require("../../lib/mailer");
const { createHttpError } = require("../../middleware/error-handler");

// Where requests from the marketing site's contact form go
const LEADS_EMAIL = () => process.env.LEADS_EMAIL || "hello@webrizen.com";
const STORE_COUNTS = ["1", "2–5", "6–15", "16+"];

/** One line of text: no line breaks (they could forge mail headers), cut to a sensible length */
const line = (value, max = 120) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Checks a request from the contact form. Throws a 400 a visitor can understand. */
function readLead(input) {
  const body = input && typeof input === "object" ? input : {};
  const lead = {
    restaurant: line(body.restaurant),
    name: line(body.name),
    phone: line(body.phone, 30),
    email: line(body.email, 200).toLowerCase(),
    city: line(body.city),
    stores: STORE_COUNTS.includes(body.stores) ? body.stores : "1",
    message: String(body.message ?? "").trim().slice(0, 2000)
  };
  if (!lead.restaurant || !lead.name || !lead.city) throw createHttpError(400, "Fill in your restaurant, name and city.");
  const checked = checkIndianMobile(lead.phone, "We'll use it to contact you.");
  if (checked.error) throw createHttpError(400, checked.error.replace(/\.?$/, "."));
  lead.phone = checked.phone;
  if (lead.email && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(lead.email)) throw createHttpError(400, "Enter a valid email address.");
  return lead;
}

/** Emails the request to the team. It only counts as received when the mail server took it. */
async function submitLead(input) {
  const lead = readLead(input);
  const failed = () => createHttpError(503, "We couldn't send your request just now.");
  let sent;
  try {
    sent = await sendMail({
      to: LEADS_EMAIL(),
      replyTo: lead.email || undefined,
      subject: `New enquiry: ${lead.restaurant}, ${lead.city}`,
      text: [
        `Restaurant: ${lead.restaurant}`,
        `Name: ${lead.name}`,
        `Phone: ${lead.phone}`,
        `Email: ${lead.email || "not given"}`,
        `City: ${lead.city}`,
        `Locations: ${lead.stores}`,
        "",
        lead.message || "No message."
      ].join("\n")
    });
  } catch (error) {
    console.error("[Leads] Could not send an enquiry:", error.message);
    throw failed();
  }
  if (!sent) throw failed(); // email is not set up on this server
  return { received: true };
}

module.exports = { submitLead, readLead };
