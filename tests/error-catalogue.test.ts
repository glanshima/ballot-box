import { describe, expect, it } from 'vitest';
import { errorPayload, ERROR_CATALOGUE } from '@/lib/errors/catalogue';
import { AppError } from '@/lib/app-error';

describe('error catalogue', () => {
  it('provides user guidance and severity for every stable code', () => {
    for (const [code, details] of Object.entries(ERROR_CATALOGUE)) {
      expect(details.title, code).toBeTruthy();
      expect(details.message, code).toBeTruthy();
      expect(details.nextStep, code).toBeTruthy();
      if (code === 'SYS_UNEXPECTED' || code.startsWith('ELC_') || code.startsWith('BILL_')) {
        expect('whereToGo' in details ? details.whereToGo : undefined, code).toBeTruthy();
        expect('contact' in details ? details.contact : undefined, code).toBeTruthy();
      }
      expect(['error', 'warning', 'info']).toContain(details.severity);
    }
  });

  it('keeps API error text compatible and includes stable metadata', () => {
    const response = errorPayload('VOT_NOT_OPEN');
    expect(response.error).toBe('The scheduled voting period has not started.');
    expect(response.errorCode).toBe('VOT_NOT_OPEN');
    expect(response.nextStep).toContain('Return to this link');
    expect(response).not.toHaveProperty('whereToGo');
    expect(response).not.toHaveProperty('contact');
  });

  it('marks unknown operation outcomes as unsafe to repeat blindly', () => {
    const response = errorPayload('SYS_UNEXPECTED', { referenceId: 'ref-123' });
    expect(response.operationMayHaveChanged).toBe(true);
    expect(response.retryable).toBe(false);
    expect(response.referenceId).toBe('ref-123');
    expect(response.error).not.toContain('database');
    expect(response.whereToGo).toContain('Payment Review');
    expect(response.contact).toContain('Administrator');
  });

  it('gives results export failures safe retry and escalation guidance', () => {
    const response = errorPayload('RES_EXPORT_FAILED', { referenceId: 'export-ref-123' });
    expect(response.retryable).toBe(true);
    expect(response.operationMayHaveChanged).toBe(false);
    expect(response.referenceId).toBe('export-ref-123');
    expect(response.whereToGo).toContain('Results');
    expect(response.contact).toContain('Election Manager');
  });

  it('preserves existing AppError message-only call sites', () => {
    expect(new AppError('Election is locked.').message).toBe('Election is locked.');
    const coded = new AppError('Voting is closed.', { code: 'VOT_CLOSED' });
    expect(coded.code).toBe('VOT_CLOSED');
    expect(coded.nextStep).toBe(ERROR_CATALOGUE.VOT_CLOSED.nextStep);
  });
});
