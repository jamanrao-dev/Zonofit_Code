import { randomUUID } from "crypto";
import prisma from "./prisma";

export type CleanGymSuggestion = {
  gymName: string;
  area: string;
  name: string;
  contact: string;
};

const TEXT_RE = /^[\p{L}\p{M}\p{N} .,'&()\-/#]+$/u;
const PHONE_RE = /^\+?[0-9][0-9 -]{8,15}$/;
const INSTA_RE = /^@?[A-Za-z0-9._]{1,30}$/;

function norm(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

export function formatSuggestionContact(rawContact: string): string {
  if (!rawContact) return "";
  if (PHONE_RE.test(rawContact)) {
    return `Phone ${rawContact.replace(/[ -]/g, "")}`;
  }
  return `Instagram ${rawContact.replace(/^@/, "")}`;
}

export function parseGymSuggestion(
  input: unknown
): { ok: true; suggestion: CleanGymSuggestion } | { ok: false; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, message: "Please check the form and try again." };
  }

  const obj = input as Record<string, unknown>;
  const gymName = norm(obj.gymName);
  const area = norm(obj.area);
  const name = obj.name == null || obj.name === "" ? "" : norm(obj.name);
  const contact = obj.contact == null || obj.contact === "" ? "" : norm(obj.contact);

  if (!gymName || gymName.length < 2 || gymName.length > 80 || !TEXT_RE.test(gymName)) {
    return { ok: false, message: "Please enter a valid gym name." };
  }
  if (!area || area.length < 2 || area.length > 80 || !TEXT_RE.test(area)) {
    return { ok: false, message: "Please enter a valid city or area." };
  }
  if (name === null || name.length > 60 || (name && !TEXT_RE.test(name))) {
    return { ok: false, message: "Please check the name field." };
  }
  if (contact === null || contact.length > 40) {
    return { ok: false, message: "Please check the contact field." };
  }
  if (contact && !PHONE_RE.test(contact) && !INSTA_RE.test(contact)) {
    return { ok: false, message: "Enter a 10-digit phone number or an Instagram handle." };
  }
  if (obj.consent !== true) {
    return { ok: false, message: "Consent is required." };
  }

  return {
    ok: true,
    suggestion: {
      gymName,
      area,
      name,
      contact: formatSuggestionContact(contact),
    },
  };
}

export function suggestionInboxMessage(suggestion: CleanGymSuggestion): string {
  return [
    "New gym suggestion from zonofit.com/find-gym",
    "",
    `Gym name: ${suggestion.gymName}`,
    `City / area: ${suggestion.area}`,
    `Suggested by: ${suggestion.name || "—"}`,
    `Phone / Instagram: ${suggestion.contact || "—"}`,
    `Submitted: ${new Date().toISOString()}`,
  ].join("\n");
}

export async function saveGymSuggestion(suggestion: CleanGymSuggestion): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRaw`
    INSERT INTO gym_suggestions (id, gymName, area, suggestedBy, contact)
    VALUES (${id}, ${suggestion.gymName}, ${suggestion.area}, ${suggestion.name}, ${suggestion.contact})
  `;
  return id;
}
