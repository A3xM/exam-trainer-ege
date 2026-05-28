'use client'

import { useState, useEffect, useCallback, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getTaskTypesForGoal, TASK_TYPES, type TaskType, type Goal } from '@/lib/taskPrompt'
import { predictScore } from '@/lib/scorePredictor'

type Phase = 'select' | 'solving' | 'checking' | 'result'

type SessionEntry = {
  taskType: string
  taskId: string
  isCorrect: boolean
}

type TaskData = {
  condition: string
  answer: string
  hint: string
}

type CheckResult = {
  isCorrect: boolean
  explanation: string
  mistake: string | null
}

function TrainContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const goal = (searchParams.get('goal') || '80') as Goal

  const [phase, setPhase] = useState<Phase>('select')
  const [selectedType, setSelectedType] = useState<TaskType | null>(null)
  const [taskData, setTaskData] = useState<TaskData | null>(null)
  const [userAnswer, setUserAnswer] = useState('')
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null)
  const [timer, setTimer] = useState(0)
  const [isTimerRunning, setIsTimerRunning] = useState(false)
  const [session, setSession] = useState<SessionEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [showHint, setShowHint] = useState(false)

  const availableTypes = getTaskTypesForGoal(goal)
  const score = predictScore(
    session.filter(s => s.isCorrect).length,
    session.length,
    goal,
    session.map(s => ({ taskId: s.taskId, isCorrect: s.isCorrect }))
  )

  // Таймер
  useEffect(() => {
    let interval: NodeJS.Timeout
    if (isTimerRunning) {
      interval = setInterval(() => setTimer(t => t + 1), 1000)
    }
    return () => clearInterval(interval)
  }, [isTimerRunning])

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${sec.toString().padStart(2, '0')}`
  }

  const generateTask = useCallback(async (type: TaskType) => {
    setLoading(true)
    setPhase('solving')
    setSelectedType(type)
    setUserAnswer('')
    setCheckResult(null)
    setShowHint(false)
    setTimer(0)
    setIsTimerRunning(true)

    try {
      const res = await fetch('/api/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'generate', topic: type.topic, taskNumber: type.id }),
      })
      const data = await res.json()
      setTaskData(data)
    } catch {
      alert('Ошибка генерации задачи. Проверь API ключ.')
    } finally {
      setLoading(false)
    }
  }, [])

  const checkAnswer = async () => {
    if (!userAnswer.trim() || !taskData || !selectedType) return
    setIsTimerRunning(false)
    setPhase('checking')
    setLoading(true)

    try {
      const res = await fetch('/api/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'check',
          topic: selectedType.topic,
          taskNumber: selectedType.id,
          taskText: taskData.condition,
          userAnswer,
          correctAnswer: taskData.answer,
        }),
      })
      const data: CheckResult = await res.json()
      setCheckResult(data)
      setPhase('result')
      setSession(prev => [...prev, { taskType: selectedType.label, taskId: selectedType.id, isCorrect: data.isCorrect }])
    } catch {
      alert('Ошибка проверки ответа.')
    } finally {
      setLoading(false)
    }
  }

  const correct = session.filter(s => s.isCorrect).length

  return (
    <main className="min-h-screen bg-gray-950 text-white">
      {/* Хедер с прогрессом */}
      <div className="border-b border-gray-800 px-4 py-3 flex items-center justify-between max-w-2xl mx-auto">
        <button onClick={() => router.push('/')} className="text-gray-500 hover:text-white text-sm">
          ← Сменить цель
        </button>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-gray-400">
            {correct}/{session.length} верно
          </span>
          <div className={`font-bold text-lg ${score.trend === 'up' ? 'text-green-400' : score.trend === 'down' ? 'text-red-400' : 'text-yellow-400'}`}>
            ~{score.predicted} б.
          </div>
        </div>
        <div className={`text-xs px-2 py-1 rounded-full ${goal === '80' ? 'bg-blue-900 text-blue-300' : 'bg-purple-900 text-purple-300'}`}>
          Цель: {goal}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8">

        {/* Выбор типа задачи */}
        {phase === 'select' && (
          <div>
            <h2 className="text-xl font-semibold mb-2">Выбери тип задачи</h2>
            <p className="text-gray-400 text-sm mb-6">Или нажми «Случайная» — AI выберет слабое место</p>

            <button
              onClick={() => {
                const random = availableTypes[Math.floor(Math.random() * availableTypes.length)]
                generateTask(random)
              }}
              className="w-full mb-4 py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 transition-colors"
            >
              Случайная задача
            </button>

            <div className="grid gap-2">
              {availableTypes.map(type => (
                <button
                  key={type.id}
                  onClick={() => generateTask(type)}
                  className="w-full text-left px-4 py-3 bg-gray-900 border border-gray-800 hover:border-gray-600 rounded-xl transition-colors"
                >
                  <span className="text-gray-400 text-sm mr-3">{type.label}</span>
                  <span className="text-white">{type.topic}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Решение задачи */}
        {(phase === 'solving' || phase === 'checking') && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="text-sm text-gray-400">{selectedType?.label} · {selectedType?.topic}</div>
              <div className={`font-mono text-lg ${timer > 120 ? 'text-red-400' : 'text-gray-300'}`}>
                {formatTime(timer)}
              </div>
            </div>

            {loading ? (
              <div className="text-center py-16 text-gray-500">
                <div className="text-4xl mb-4">⚙️</div>
                Генерирую задачу...
              </div>
            ) : taskData ? (
              <div>
                <div className="bg-gray-900 rounded-2xl p-6 mb-4 text-lg leading-relaxed border border-gray-800">
                  {taskData.condition}
                </div>

                {showHint && (
                  <div className="bg-yellow-950 border border-yellow-800 rounded-xl p-4 mb-4 text-sm text-yellow-200">
                    💡 {taskData.hint}
                  </div>
                )}

                <div className="flex gap-2 mb-4">
                  <input
                    type="text"
                    value={userAnswer}
                    onChange={e => setUserAnswer(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && checkAnswer()}
                    placeholder="Введи ответ..."
                    className="flex-1 bg-gray-900 border border-gray-700 focus:border-white rounded-xl px-4 py-3 text-white outline-none text-lg"
                    autoFocus
                  />
                  <button
                    onClick={checkAnswer}
                    disabled={loading || !userAnswer.trim()}
                    className="px-6 py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 disabled:opacity-40 transition-colors"
                  >
                    {loading ? '...' : 'Проверить'}
                  </button>
                </div>

                <button
                  onClick={() => setShowHint(!showHint)}
                  className="text-sm text-gray-500 hover:text-gray-300"
                >
                  {showHint ? 'Скрыть подсказку' : 'Показать подсказку'}
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* Результат */}
        {phase === 'result' && checkResult && taskData && (
          <div>
            <div className={`text-center py-6 mb-6 rounded-2xl ${checkResult.isCorrect ? 'bg-green-950 border border-green-800' : 'bg-red-950 border border-red-800'}`}>
              <div className="text-4xl mb-2">{checkResult.isCorrect ? '✓' : '✗'}</div>
              <div className="font-semibold text-xl mb-1">
                {checkResult.isCorrect ? 'Верно!' : 'Неверно'}
              </div>
              <div className="text-sm text-gray-300">Правильный ответ: {taskData.answer}</div>
              {!checkResult.isCorrect && checkResult.mistake && (
                <div className="text-sm text-red-300 mt-2">Ошибка: {checkResult.mistake}</div>
              )}
            </div>

            <div className="bg-gray-900 rounded-2xl p-6 mb-4 border border-gray-800">
              <div className="text-sm text-gray-400 mb-3 font-medium">Разбор решения</div>
              <div className="text-gray-200 whitespace-pre-line leading-relaxed text-sm">
                {checkResult.explanation}
              </div>
            </div>

            {/* Прогноз балла */}
            <div className="bg-gray-900 rounded-xl p-4 mb-6 border border-gray-800 flex items-center justify-between">
              <div>
                <div className="text-xs text-gray-500 mb-1">Прогноз ЕГЭ</div>
                <div className="text-sm text-gray-300">{score.message}</div>
                {score.breakdown && (
                  <div className="text-xs text-gray-600 mt-1">{score.breakdown}</div>
                )}
              </div>
              <div className={`text-3xl font-bold ${score.trend === 'up' ? 'text-green-400' : score.trend === 'down' ? 'text-red-400' : 'text-yellow-400'}`}>
                ~{score.predicted}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => selectedType && generateTask(selectedType)}
                className="py-3 bg-gray-900 border border-gray-700 hover:border-gray-500 rounded-xl transition-colors"
              >
                Ещё такая же
              </button>
              <button
                onClick={() => setPhase('select')}
                className="py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 transition-colors"
              >
                Другой тип →
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}

export default function TrainPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gray-950 text-white flex items-center justify-center">Загрузка...</div>}>
      <TrainContent />
    </Suspense>
  )
}
