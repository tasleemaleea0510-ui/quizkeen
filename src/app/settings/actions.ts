"use server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { normalizeColor } from "@/lib/moderation";
import { normalizeUsername, passwordProblem, usernameProblem } from "@/lib/account-rules";
import { usernameTaken } from "@/lib/username-lookup";

export async function getMyUsername(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "";
  const p = await prisma.profile.findUnique({ where: { id: user.id } });
  return p?.username ?? "";
}

export async function updateUsername(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The same rule as signup: a name the login form cannot reproduce is a name
  // the person can never sign in with.
  const username = normalizeUsername((formData.get("username") as string) || "");
  if (usernameProblem(username)) redirect("/settings?msg=badname");

  let taken: boolean;
  try {
    taken = await usernameTaken(username, user.id);
  } catch {
    redirect("/settings?msg=nameerr");
  }
  if (taken) redirect("/settings?msg=taken");

  await prisma.profile.update({ where: { id: user.id }, data: { username } });
  redirect("/settings?msg=saved");
}

/**
 * Your own name colour. Staff can also set it on other people from the
 * moderation panel; this is the self-service half, so a student who is handed
 * a colour can change or drop it without asking anyone.
 */
export async function updateAccentColor(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const raw = (formData.get("color") as string) || "";
  if (!raw.trim()) {
    await prisma.profile.update({ where: { id: user.id }, data: { accentColor: null } });
    redirect("/settings?msg=colorcleared");
  }

  const color = normalizeColor(raw);
  if (!color) redirect("/settings?msg=colorbad");

  await prisma.profile.update({ where: { id: user.id }, data: { accentColor: color } });
  redirect("/settings?msg=colorsaved");
}

export async function updatePassword(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const password = (formData.get("password") as string) || "";
  const problem = passwordProblem(password);
  if (problem) redirect(`/settings?msg=${problem.includes("högst") ? "passlong" : "passshort"}`);

  const { error } = await supabaseAdmin.auth.admin.updateUserById(user.id, { password });
  if (error) redirect(`/settings?msg=passerr&err=${encodeURIComponent(error.message)}`);
  redirect("/settings?msg=passsaved");
}