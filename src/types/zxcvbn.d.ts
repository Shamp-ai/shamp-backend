declare module 'zxcvbn' {
  interface ZXCVBNResult {
    score: number;
    feedback?: {
      warning?: string;
      suggestions?: string[];
    };
    crack_times_display?: any;
    [key: string]: any;
  }
  const zxcvbn: (password: string) => ZXCVBNResult;
  export default zxcvbn;
} 