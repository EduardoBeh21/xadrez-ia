export type LevelId = 'iniciante' | 'intermediario' | 'avancado' | 'especialista';

export interface Level {
  id: LevelId;
  name: string;
  description: string;
  /** Quantos lances à frente o motor procura, no máximo. */
  maxDepth: number;
  /** Tempo máximo de cálculo. Se acabar, vale a última profundidade completa. */
  timeLimitMs: number;
  /** Quanto um candidato pode ser pior que o melhor lance (100 = um peão). */
  maxLoss: number;
  /** Quantos candidatos, no máximo, são oferecidos à IA. */
  maxCandidates: number;
}

export const LEVELS: Level[] = [
  {
    id: 'iniciante',
    name: 'Iniciante',
    description: 'Olha um lance à frente e erra com frequência.',
    maxDepth: 1,
    timeLimitMs: 300,
    maxLoss: 200,
    maxCandidates: 6,
  },
  {
    id: 'intermediario',
    name: 'Intermediário',
    description: 'Prevê a sua resposta e aceita pequenas imprecisões.',
    maxDepth: 2,
    timeLimitMs: 700,
    maxLoss: 80,
    maxCandidates: 5,
  },
  {
    id: 'avancado',
    name: 'Avançado',
    description: 'Calcula três lances e quase não entrega peças.',
    maxDepth: 3,
    timeLimitMs: 1500,
    maxLoss: 40,
    maxCandidates: 4,
  },
  {
    id: 'especialista',
    name: 'Especialista',
    description: 'Calcula até quatro lances e só joga os melhores.',
    maxDepth: 4,
    timeLimitMs: 3000,
    maxLoss: 15,
    maxCandidates: 3,
  },
];

export function getLevel(id: LevelId): Level {
  const level = LEVELS.find((item) => item.id === id);
  if (!level) throw new Error(`Nível desconhecido: ${id}`);
  return level;
}
