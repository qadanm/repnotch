export interface ReceiptOperationLike {
  kind: string;
  body: string;
}

export type OperationReceiptContract =
  | {
      ok: true;
      kind: 'cardio' | 'lift' | 'walk' | 'setup';
      version: number;
      generation: number | null;
      canonicalText: string | null;
      legacy: boolean;
    }
  | { ok: false; error: string };

export function operationReceiptContract(op: ReceiptOperationLike): OperationReceiptContract;
export function sha256Hex(text: string): Promise<string>;
