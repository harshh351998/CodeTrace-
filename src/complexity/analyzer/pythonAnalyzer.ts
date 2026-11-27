import {
  ComplexityAnalysis,
  LanguageComplexityAnalyzer,
  RuntimeComplexityHint,
} from '../models/complexity';
import { hashSourceCode } from '../controlFlow/cfgAnalysis';
import { apiPostJson } from '../../config/api';

type RawComplexityResponse = Omit<ComplexityAnalysis, 'analyzedSourceHash'>;

export class PythonComplexityAnalyzer implements LanguageComplexityAnalyzer {
  readonly language = 'python' as const;
  readonly supported = true;

  async analyze(
    source: string,
    runtimeHint?: RuntimeComplexityHint | null
  ): Promise<ComplexityAnalysis> {
    const raw = await apiPostJson<RawComplexityResponse>('/api/complexity', {
      language: 'python',
      source,
    });

    // Attach optional supporting runtime observation without altering symbolic Big-O
    const inputs = raw.inputs.map((inp) => {
      if (
        runtimeHint &&
        inp.kind === 'collection' &&
        inp.name in runtimeHint.observedCollectionLengths
      ) {
        const observedLen = runtimeHint.observedCollectionLengths[inp.name];
        return {
          ...inp,
          estimatedSize: `n = length(${inp.name}) (currently ${observedLen})`,
        };
      }
      return inp;
    });

    return {
      ...raw,
      inputs,
      analyzedSourceHash: hashSourceCode(source),
    };
  }
}

export const pythonComplexityAnalyzer = new PythonComplexityAnalyzer();
