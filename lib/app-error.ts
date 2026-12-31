import { ERROR_CATALOGUE, type ErrorCode, type ErrorSeverity } from './errors/catalogue';

export type AppErrorOptions = {
  code?: ErrorCode;
  title?: string;
  nextStep?: string;
  whereToGo?: string;
  contact?: string;
  severity?: ErrorSeverity;
  retryable?: boolean;
  operationMayHaveChanged?: boolean;
};

/** A business-rule failure whose message is safe to show to the user. */
export class AppError extends Error {
  readonly code?: ErrorCode;
  readonly title?: string;
  readonly nextStep?: string;
  readonly whereToGo?: string;
  readonly contact?: string;
  readonly severity?: ErrorSeverity;
  readonly retryable?: boolean;
  readonly operationMayHaveChanged?: boolean;

  constructor(message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.code = options.code;
    const catalogueEntry = options.code ? ERROR_CATALOGUE[options.code] : undefined;
    const guidance = catalogueEntry as (typeof ERROR_CATALOGUE)[ErrorCode] & { whereToGo?: string; contact?: string } | undefined;
    this.title = options.title ?? catalogueEntry?.title;
    this.nextStep = options.nextStep ?? catalogueEntry?.nextStep;
    this.whereToGo = options.whereToGo ?? guidance?.whereToGo;
    this.contact = options.contact ?? guidance?.contact;
    this.severity = options.severity ?? catalogueEntry?.severity;
    this.retryable = options.retryable ?? catalogueEntry?.retryable;
    this.operationMayHaveChanged = options.operationMayHaveChanged ?? false;
  }
}
