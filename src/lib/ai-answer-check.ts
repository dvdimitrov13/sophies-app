import type Anthropic from "@anthropic-ai/sdk";

export interface CheckInput {
  userAttempt: string;
  promptSentence: string;
  referenceAnswer: string;
  direction: string;
}

export interface CheckResult {
  accepted: boolean;
  note: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    accepted: { type: "boolean" },
    note: { type: "string" },
  },
  required: ["accepted", "note"],
  additionalProperties: false,
};

// Judges a flashcard answer the way a relaxed native speaker would: the
// stored sentence is one good translation, not the only accepted one.
export async function checkAnswer(
  client: Anthropic,
  { userAttempt, promptSentence, referenceAnswer, direction }: CheckInput
): Promise<CheckResult> {
  const isEnToBg = direction !== "bg-to-en";
  const source = isEnToBg ? "English" : "Bulgarian";
  const target = isEnToBg ? "Bulgarian" : "English";

  const message = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 2000,
    output_config: {
      effort: "low",
      format: { type: "json_schema", schema: SCHEMA },
    },
    system: `You check a beginner's flashcard answers for a ${source}-to-${target} translation exercise. You judge the way a relaxed native speaker would, not the way an exam marker would.

The reference answer is one good translation, not the only one. Accept the attempt if a native ${target} speaker would understand it as saying the same thing and would not wince at it. That includes:
- different but natural wording or idioms (for "My name is Dimitar": "Казвам се Димитър", "Името ми е Димитър" and "Моето име е Димитър" are all fine)
- different word order, dropped or added pronouns, synonyms, and contractions
- missing punctuation, capital letters, or a single small typo
- British or American English, when the answer is in English

Reject it only if the meaning changes, something important is missing, or there is a grammar mistake a native speaker would clearly notice (wrong verb person, wrong gender agreement, and so on).

For the note, write one short, friendly sentence in English:
- accepted and close to the reference: just a short confirmation
- accepted but worded differently: confirm it is correct, then mention the reference wording as another way to say it
- rejected: name the one real problem, without giving away the whole answer`,
    messages: [
      {
        role: "user",
        content: `${source} sentence: ${promptSentence}
Reference ${target} translation: ${referenceAnswer}
Student's ${target} translation: ${userAttempt}`,
      },
    ],
  });

  if (message.stop_reason === "refusal") {
    throw new Error("Model declined the check");
  }
  const textBlock = message.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text in check response");
  }
  return JSON.parse(textBlock.text) as CheckResult;
}
