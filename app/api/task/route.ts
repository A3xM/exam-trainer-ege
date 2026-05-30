import Groq from 'groq-sdk'
import { NextRequest, NextResponse } from 'next/server'
import { buildPrompt } from '@/lib/taskPrompt'

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY })

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { mode, topic, taskNumber, taskText, userAnswer, correctAnswer, failCount } = body

    const variant = Math.floor(Math.random() * 99999)
    const prompt = mode === 'generate'
      ? buildPrompt({ mode: 'generate', topic, taskNumber, variant })
      : buildPrompt({ mode: 'check', topic, taskNumber, taskText, userAnswer, correctAnswer, failCount: failCount ?? 0 })

    const completion = await groq.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'system',
          content: 'Ты — точный математический помощник. При генерации задач ВСЕГДА проверяй вычисления перед финальным ответом. Никогда не давай ответ не решив задачу. Отвечай только валидным JSON без markdown.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 1536,
      temperature: 0.95,
      seed: variant,
    })

    const text = completion.choices[0]?.message?.content || ''

    // Очищаем от возможных markdown-обёрток
    const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
    const parsed = JSON.parse(clean)

    // Убираем solution_check — это внутренняя самопроверка модели, ученику не показываем
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { solution_check, ...taskForClient } = parsed

    // Гарантируем наличие explanation в check-режиме
    if (mode === 'check' && !taskForClient.explanation) {
      taskForClient.explanation = `Правильный ответ: ${correctAnswer}.\n\nМодель не смогла сформировать подробное объяснение для этой задачи. Попробуй нажать «Ещё такая же» — следующий разбор будет полным.`
    }

    return NextResponse.json(taskForClient)
  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json({ error: 'Ошибка генерации задачи' }, { status: 500 })
  }
}
