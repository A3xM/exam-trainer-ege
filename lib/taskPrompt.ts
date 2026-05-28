export type TaskType = {
  id: string
  label: string
  topic: string
  difficulty: 'base' | 'profile'
}

export const TASK_TYPES: TaskType[] = [
  { id: '1', label: 'Задание 1', topic: 'Простые вычисления и округление', difficulty: 'base' },
  { id: '2', label: 'Задание 2', topic: 'Наглядная геометрия', difficulty: 'base' },
  { id: '3', label: 'Задание 3', topic: 'Статистика и теория вероятностей', difficulty: 'base' },
  { id: '4', label: 'Задание 4', topic: 'Уравнения', difficulty: 'base' },
  { id: '5', label: 'Задание 5', topic: 'Неравенства', difficulty: 'base' },
  { id: '6', label: 'Задание 6', topic: 'Функции и графики', difficulty: 'base' },
  { id: '7', label: 'Задание 7', topic: 'Стереометрия', difficulty: 'base' },
  { id: '8', label: 'Задание 8', topic: 'Производная и первообразная', difficulty: 'base' },
  { id: '9', label: 'Задание 9', topic: 'Задачи на проценты и реальный контекст', difficulty: 'base' },
  { id: '11', label: 'Задание 11', topic: 'Тригонометрия', difficulty: 'profile' },
  { id: '12', label: 'Задание 12', topic: 'Логарифмы и показательные', difficulty: 'profile' },
  { id: '13', label: 'Задание 13', topic: 'Уравнения (профиль)', difficulty: 'profile' },
  { id: '14', label: 'Задание 14', topic: 'Геометрия (профиль)', difficulty: 'profile' },
]

export type Goal = '80' | '100'

// Возвращает список типов задач для выбранной цели
export function getTaskTypesForGoal(goal: Goal): TaskType[] {
  if (goal === '80') return TASK_TYPES.filter(t => t.difficulty === 'base')
  return TASK_TYPES
}

// Главный промпт — один вызов делает всё три: генерирует, проверяет, объясняет
export function buildPrompt(params: {
  mode: 'generate'
  topic: string
  taskNumber: string
  variant?: number
}): string
export function buildPrompt(params: {
  mode: 'check'
  topic: string
  taskNumber: string
  taskText: string
  userAnswer: string
  correctAnswer: string
}): string
export function buildPrompt(params: {
  mode: 'generate' | 'check'
  topic: string
  taskNumber: string
  taskText?: string
  userAnswer?: string
  correctAnswer?: string
  variant?: number
}): string {
  if (params.mode === 'generate') {
    const variant = params.variant ?? Math.floor(Math.random() * 10000)
    return `Ты — генератор задач ЕГЭ по математике (профильный уровень).

Сгенерируй одну УНИКАЛЬНУЮ задачу типа «Задание ${params.taskNumber} ЕГЭ» по теме: ${params.topic}.
Вариант #${variant} — используй другие числа и контекст, не повторяй стандартные примеры.

Требования к задаче:
- Точно соответствует формату и сложности реального ЕГЭ
- Условие чёткое, без лишних слов
- Числа конкретные, ответ — одно число или выражение
- Не используй LaTeX, только обычный текст с Unicode (², ³, √, ≤, ≥)
- Выбирай числа так, чтобы ответ получался целым или простой дробью

ВАЖНО: перед тем как записать answer, реши задачу самостоятельно шаг за шагом и убедись в правильности ответа. Запиши ход решения в поле "solution_check" — это поможет избежать ошибок.

Ответ строго в формате JSON (без markdown, без \`\`\`):
{
  "condition": "текст условия задачи",
  "solution_check": "твоё пошаговое решение для самопроверки",
  "answer": "правильный ответ (только итоговое число или выражение)",
  "hint": "короткая подсказка, как подходить к решению (1-2 предложения)"
}`
  }

  return `Ты — репетитор по математике ЕГЭ. Проверь решение ученика.

Задача (Задание ${params.taskNumber}, тема: ${params.topic}):
${params.taskText}

Правильный ответ: ${params.correctAnswer}
Ответ ученика: ${params.userAnswer}

Ответ строго в формате JSON (без markdown, без \`\`\`):
{
  "isCorrect": true/false,
  "explanation": "пошаговое объяснение решения (3-5 шагов, понятным языком для школьника)",
  "mistake": "если неправильно — конкретно какая ошибка допущена, если правильно — null"
}`
}
