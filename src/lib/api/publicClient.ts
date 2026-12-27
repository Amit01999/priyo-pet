import axios from 'axios';

export const isolatedPostgres = import.meta.env.DEV && import.meta.env.MODE === 'postgres-isolated';
const rehearsal = import.meta.env.DEV && import.meta.env.MODE === 'postgres-rehearsal';
const release = import.meta.env.PROD && import.meta.env.MODE === 'postgres-release';
export const API_BASE_URL = rehearsal ? 'http://127.0.0.1:4407/api' : isolatedPostgres ? 'http://127.0.0.1:4406/api' : release ? '/api' :
  (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api');
export const postgresWorkspace = isolatedPostgres || rehearsal || release;
export const publicApi = axios.create({ baseURL: API_BASE_URL });
