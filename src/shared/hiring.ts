export interface Brief {
  title: string;
  company: string;
  location: string;
  pay: string;
  description: string;
  skills: string[];
}
export interface Opening extends Brief {
  code: string;
  open: boolean;
}
export interface WorkSample {
  skill: string;
  contribution: string;
  url: string;
}
export type Decision = 'shortlisted' | 'invited' | 'declined';
export interface Submission {
  id: number;
  code: string;
  name: string;
  samples: WorkSample[];
  status: 'submitted' | Decision | 'accepted' | 'passed';
  note: string;
  updated: string;
}
export interface HiringData {
  owned: Opening[];
  received: Submission[];
  sent: (Submission & { role: Opening })[];
}
