export const APPENDIX_START: string;
export const APPENDIX_END: string;
export function engineAppendix(surface: { indexes: Record<string, { name: string; from: string }[]> }): string;
