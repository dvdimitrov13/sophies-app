import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { checkAnswer } from "@/lib/ai-answer-check";

const client = new Anthropic();

export async function POST(request: NextRequest) {
  try {
    const { userAttempt, promptSentence, referenceAnswer, direction } =
      await request.json();

    if (!userAttempt || !promptSentence || !referenceAnswer) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    const result = await checkAnswer(client, {
      userAttempt,
      promptSentence,
      referenceAnswer,
      direction,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Check error:", error);
    return NextResponse.json(
      { error: "Failed to check answer" },
      { status: 500 }
    );
  }
}
