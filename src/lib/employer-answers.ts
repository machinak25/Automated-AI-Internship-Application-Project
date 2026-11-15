import { supabase } from "./supabase";

/**
 * Answers that are different for every employer, kept apart from the universal
 * questionnaire so one employer's answer is never reused for another.
 */
export type EmployerAnswer = {
  id: string;
  employer_name: string;
  previously_worked: boolean | null;
  how_heard: string | null;
  notes: string | null;
};

export type EmployerAnswerInput = Omit<EmployerAnswer, "id">;

export const EMPLOYER_ANSWER_COLUMNS = "id, employer_name, previously_worked, how_heard, notes";

export async function fetchEmployerAnswers(userId: string) {
  const { data, error } = await supabase
    .from("employer_answers")
    .select(EMPLOYER_ANSWER_COLUMNS)
    .eq("user_id", userId)
    .order("employer_name", { ascending: true });
  return { employerAnswers: (data ?? []) as unknown as EmployerAnswer[], error };
}

export async function saveEmployerAnswer(userId: string, input: EmployerAnswerInput, id?: string) {
  if (id) {
    const { error } = await supabase
      .from("employer_answers")
      .update({ ...input, updated_at: new Date().toISOString() })
      .eq("id", id);
    return { error };
  }
  const { error } = await supabase.from("employer_answers").insert({ user_id: userId, ...input });
  return { error };
}

export async function deleteEmployerAnswer(id: string) {
  const { error } = await supabase.from("employer_answers").delete().eq("id", id);
  return { error };
}
