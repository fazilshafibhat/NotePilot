import {
    YoutubeTranscript,
    YoutubeTranscriptDisabledError,
    YoutubeTranscriptNotAvailableError,
    YoutubeTranscriptTooManyRequestError,
    YoutubeTranscriptVideoUnavailableError,
} from "youtube-transcript";
import { ValidationError } from "../types/app-error.js";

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

export async function fetchYoutubeTranscript(url: string) {
    const videoId =
        url.match(
            /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/,
        )?.[1] ?? url.match(/youtube\.com\/shorts\/([\w-]{11})/)?.[1];

    if (!videoId) {
        throw new ValidationError("Enter a valid YouTube URL");
    }

    let content: string;
    try {
        const segments = await YoutubeTranscript.fetchTranscript(videoId);
        content = segments.map((segment) => segment.text).join(" ").trim();
    } catch (error) {
        console.error(`YouTube transcript failed for ${videoId}:`, error);
        throw new ValidationError(describeTranscriptError(error));
    }

    if (!content) {
        throw new ValidationError("No transcript found for this video");
    }

    return { videoId, content };
}
