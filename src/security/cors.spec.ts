import { Logger } from '@nestjs/common';
import {
  corsOriginCallback,
  isCorsOriginAllowed,
  logCorsConfiguration,
  parseCorsOrigins,
} from './cors';

describe('CORS_ORIGINS', () => {
  const front = 'http://localhost:5174';

  it.each([
    'http://localhost:5173,http://localhost:5174',
    'http://localhost:5173, http://localhost:5174',
    'http://localhost:5173;http://localhost:5174',
    'http://localhost:5173 http://localhost:5174',
    '"http://localhost:5173,http://localhost:5174"',
    'http://localhost:5173/,http://localhost:5174/',
    'localhost:5173,localhost:5174',
    'HTTP://LOCALHOST:5174',
  ])('accepts %j', (value) => {
    expect(isCorsOriginAllowed(front, value)).toBe(true);
  });

  it.each([
    ['https://localhost:5174', 'scheme differs'],
    ['http://127.0.0.1:5174', 'host differs'],
    ['http://localhost:5175', 'port differs'],
    ['https://admin.example.com', 'other domain'],
  ])('refuses when the list is %j (%s)', (value) => {
    expect(isCorsOriginAllowed(front, value)).toBe(false);
  });

  it('accepts any origin when the list is empty or missing', () => {
    expect(isCorsOriginAllowed(front, '')).toBe(true);
    expect(isCorsOriginAllowed(front, undefined)).toBe(true);
    expect(isCorsOriginAllowed(front, ' , ; ')).toBe(true);
  });

  it('always accepts requests without Origin (mobile apps)', () => {
    expect(isCorsOriginAllowed(undefined, 'https://admin.example.com')).toBe(
      true,
    );
  });

  it('normalizes the list', () => {
    expect(parseCorsOrigins(" 'https://A.example/' ; b.example:8080 ")).toEqual(
      ['https://a.example', 'b.example:8080'],
    );
  });

  it('warns once per refused origin and still answers the callback', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const saved = process.env.CORS_ORIGINS;
    process.env.CORS_ORIGINS = 'https://admin.example';
    const cb = jest.fn();
    corsOriginCallback('https://evil-once.example', cb);
    corsOriginCallback('https://evil-once.example', cb);
    expect(cb).toHaveBeenNthCalledWith(1, null, false);
    expect(cb).toHaveBeenNthCalledWith(2, null, false);
    expect(warn).toHaveBeenCalledTimes(1);
    process.env.CORS_ORIGINS = saved;
    warn.mockRestore();
  });

  it('logs what the API understood at startup', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    logCorsConfiguration('http://localhost:5173; localhost:5174');
    expect(log).toHaveBeenCalledWith(
      'Origines autorisées : http://localhost:5173, localhost:5174',
    );
    logCorsConfiguration('');
    expect(log).toHaveBeenLastCalledWith(
      'CORS_ORIGINS vide : toutes les origines sont acceptées.',
    );
    log.mockRestore();
  });
});
