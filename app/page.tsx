'use client'

import { useRouter } from 'next/navigation'

export default function Home() {
  const router = useRouter()

  const handleGoal = (goal: '80' | '100') => {
    router.push(`/train?goal=${goal}`)
  }

  return (
    <main className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center px-4">
      <div className="max-w-lg w-full text-center">
        <div className="mb-2 text-sm text-gray-400 tracking-widest uppercase">ЕГЭ Математика</div>
        <h1 className="text-4xl font-bold mb-4">Exam Trainer</h1>
        <p className="text-gray-400 mb-12 text-lg">
          Бесконечные вариации задач. Прогноз твоего балла в реальном времени.
        </p>

        <div className="mb-6 text-sm text-gray-500">Какой балл ты хочешь получить?</div>

        <div className="grid grid-cols-2 gap-4">
          <button
            onClick={() => handleGoal('80')}
            className="bg-gray-900 border border-gray-700 hover:border-blue-500 rounded-2xl p-8 transition-all duration-200 text-left"
          >
            <div className="text-5xl font-bold text-blue-400 mb-3">80</div>
            <div className="text-white font-medium mb-2">Хочу 80+</div>
            <div className="text-gray-400 text-sm">База + часть профиля. Задания 1–9 с упором на надёжность.</div>
            <div className="mt-4 text-xs text-gray-600">Поступление в большинство вузов</div>
          </button>

          <button
            onClick={() => handleGoal('100')}
            className="bg-gray-900 border border-gray-700 hover:border-purple-500 rounded-2xl p-8 transition-all duration-200 text-left"
          >
            <div className="text-5xl font-bold text-purple-400 mb-3">100</div>
            <div className="text-white font-medium mb-2">Хочу 100</div>
            <div className="text-gray-400 text-sm">Полный профиль. Все типы задач, включая сложные.</div>
            <div className="mt-4 text-xs text-gray-600">Топовые вузы и олимпиады</div>
          </button>
        </div>

        <p className="mt-8 text-xs text-gray-600">
          AI генерирует уникальные задачи под твой уровень и показывает, на какой балл ты идёшь
        </p>
      </div>
    </main>
  )
}
