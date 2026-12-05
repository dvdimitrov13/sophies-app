import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

const client = new Anthropic();

export async function POST(request: NextRequest) {
  try {
    const { userAttempt, correctSentence, englishSentence, englishWord, direction } =
      await request.json();

    const isEnToBg = direction !== "bg-to-en";

    if (!userAttempt || !correctSentence) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    const message = await client.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      messages: [
        {
          role: "user",
          content: `You are a relaxed, friendly Bulgarian tutor helping a beginner. You care about whether they can say the thing naturally, not whether they match one textbook answer.

The student tried to translate this ${isEnToBg ? "English sentence into Bulgarian" : "Bulgarian sentence into English"}:
${isEnToBg ? "English" : "Bulgarian"}: "${englishSentence}" (key word: "${englishWord}")

Their attempt: "${userAttempt}"
One correct translation: "${correctSentence}"

Other wordings can be just as correct as this one, so never push them towards its exact words. Word order, dropped or added pronouns, synonyms and idioms (for "My name is Dimitar", "Казвам се Димитър" is as good as "Името ми е Димитър") are not mistakes.

Give a short, encouraging hint (2-3 sentences max) that helps them get closer to the correct answer WITHOUT revealing the full sentence. You can:
- Point out which parts they got right
- Hint at specific words they're missing or got wrong
- Give a grammar tip if relevant
- Reveal individual words they're struggling with, but never the whole sentence

The app already accepts differences in punctuation, capital letters, contractions ("I'm" vs "I am") and British vs American English ("colour"/"color", "mum"/"mom", "flat"/"apartment"), so never mention any of those. Only point out what actually makes their attempt wrong: a change in meaning, a missing piece, or a grammar mistake a native speaker would notice.

Keep it warm and supportive. Respond in British English. Do not include the full correct sentence.`,
        },
      ],
    });

    const textBlock = message.content.find((b) => b.type === "text");
    const text = textBlock && textBlock.type === "text" ? textBlock.text : "";

    return NextResponse.json({ hint: text.trim() });
  } catch (error) {
    console.error("Hint error:", error);
    return NextResponse.json(
      { error: "Failed to generate hint" },
      { status: 500 }
    );
  }
}
