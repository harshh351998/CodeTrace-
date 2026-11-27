import { ComplexityLanguage, LanguageComplexityAnalyzer } from '../models/complexity';
import { pythonComplexityAnalyzer } from './pythonAnalyzer';

const analyzers: Partial<Record<ComplexityLanguage, LanguageComplexityAnalyzer>> = {
  python: pythonComplexityAnalyzer,
};

export function getComplexityAnalyzer(
  language: ComplexityLanguage
): LanguageComplexityAnalyzer | null {
  return analyzers[language] ?? null;
}
