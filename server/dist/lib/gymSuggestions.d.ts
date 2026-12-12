export type CleanGymSuggestion = {
    gymName: string;
    area: string;
    name: string;
    contact: string;
};
export declare function formatSuggestionContact(rawContact: string): string;
export declare function parseGymSuggestion(input: unknown): {
    ok: true;
    suggestion: CleanGymSuggestion;
} | {
    ok: false;
    message: string;
};
export declare function suggestionInboxMessage(suggestion: CleanGymSuggestion): string;
export declare function saveGymSuggestion(suggestion: CleanGymSuggestion): Promise<string>;
//# sourceMappingURL=gymSuggestions.d.ts.map