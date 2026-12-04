import {
    YoutubeTranscript,
    YoutubeTranscriptDisabledError,
    YoutubeTranscriptNotAvailableError,
    YoutubeTranscriptTooManyRequestError,
    YoutubeTranscriptVideoUnavailableError,
} from "youtube-transcript";
import { ValidationError } from "../types/app-error.js";

const SUPADATA_TRANSCRIPT_URL = "https://api.supadata.ai/v1/transcript";

/** Turns a transcript library error into a message the user can act on. */
function describeTranscriptError(error: unknown): string {
    if (error instanceof YoutubeTranscriptVideoUnavailableError) {
        return "This video is unavailable. Check the URL, and that the video is public.";
    }
    if (
        error instanceof YoutubeTranscriptDisabledError ||
        error instanceof YoutubeTranscriptNotAvailableError
    ) {
        return "This video has no captions that can be read. Try a video with captions (CC).";
    }
    if (error instanceof YoutubeTranscriptTooManyRequestError) {
        return "YouTube is blocking transcript requests from the server right now. Try again later.";
    }
    return "Could not fetch the transcript for this video.";
}

/**
 * Reads captions straight from YouTube's page. Free, but YouTube often
 * refuses these requests from hosting providers' servers.
 */
async function fetchFromYoutube(videoId: string): Promise<string> {
    const segments = await YoutubeTranscript.fetchTranscript(videoId);
    return segments.map((segment) => segment.text).join(" ").trim();
}

/**
 * Reads the video's existing captions through Supadata's API, which YouTube
 * does not block. Used only when `SUPADATA_API_KEY` is set.
 */
async function fetchFromSupadata(videoId: string, apiKey: string): Promise<string> {
    const params = new URLSearchParams({
        url: `https://www.youtube.com/watch?v=${videoId}`,
        text: "true",
        // Only existing captions: no slow, paid AI transcription jobs.
        mode: "native",
    });

    const response = await fetch(`${SUPADATA_TRANSCRIPT_URL}?${params}`, {
        headers: { "x-api-key": apiKey },
    });

    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Supadata returned ${response.status}: ${body.slice(0, 300)}`);
    }

    const data = (await response.json()) as { content?: unknown };
    return typeof data.content === "string" ? data.content.trim() : "";
}

export async function fetchYoutubeTranscript(url: string) {
    const videoId =
        url.match(
            /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/,
        )?.[1] ?? url.match(/youtube\.com\/shorts\/([\w-]{11})/)?.[1];

    if (!videoId) {
        throw new ValidationError("Enter a valid YouTube URL");
    }

    let content = "";
    let youtubeError: unknown;
    try {
        content = await fetchFromYoutube(videoId);
    } catch (error) {
        youtubeError = error;
        console.error(`YouTube transcript failed for ${videoId}:`, error);
    }

    const supadataKey = process.env.SUPADATA_API_KEY?.trim();
    if (!content && supadataKey) {
        try {
            content = await fetchFromSupadata(videoId, supadataKey);
        } catch (error) {
            console.error(`Supadata transcript failed for ${videoId}:`, error);
        }
    }

    if (!content) {
        throw new ValidationError(
            youtubeError
                ? describeTranscriptError(youtubeError)
                : "No transcript found for this video",
        );
    }

    return { videoId, content };
}
