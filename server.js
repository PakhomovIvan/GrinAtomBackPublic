require('dotenv').config()
const express = require('express')
const { Pool } = require('pg')
const cors = require('cors')
const swaggerJsdoc = require('swagger-jsdoc')
const swaggerUi = require('swagger-ui-express')

const app = express()
const PORT = process.env.PORT || 5000

// PostgreSQL
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
})

pool.on('connect', (client) => {
  console.log('Connected to DB:', client.database)
})
pool.on('error', (err) => {
  console.error('Pool error:', err.message)
})

// CORS
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    credentials: false,
  })
)

app.use(express.json())

// Swagger
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Meeting Protocols API',
      version: '1.0.0',
      description: 'API для управления протоколами совещаний и поручениями',
    },
    servers: [{ url: `http://v324131.hosted-by-vdsina.com:${PORT}` }],
    components: {
      schemas: {
        MeetingProtocol: {
          type: 'object',
          properties: {
            id: {
              type: 'integer',
              description: 'Уникальный идентификатор протокола',
            },
            title: {
              type: 'string',
              description: 'Название совещания',
            },
            section: {
              type: 'string',
              description: 'Раздел совещания',
            },
            text: {
              type: 'string',
              description: 'Текст поручения',
            },
            plan_date: {
              type: 'string',
              format: 'date',
              description: 'Дата планового выполнения',
            },
            responsible: {
              type: 'string',
              description: 'ФИО ответственного сотрудника',
            },
            fact_date: {
              type: 'string',
              format: 'date',
              description: 'Дата фактического выполнения',
            },
            status: {
              type: 'string',
              description: 'Статус поручения',
            },
          },
          required: ['title', 'section', 'text', 'plan_date'],
        },
      },
    },
  },
  apis: ['./server.js'],
}
const specs = swaggerJsdoc(swaggerOptions)
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs))

function formatDates(row) {
  if (row.plan_date && row.plan_date instanceof Date) {
    row.plan_date = row.plan_date.toISOString().split('T')[0]
  }
  if (row.fact_date && row.fact_date instanceof Date) {
    row.fact_date = row.fact_date.toISOString().split('T')[0]
  }
  return row
}

// CRUD

/**
 * @swagger
 * /api/protocols:
 *   get:
 *     tags: [Protocols]
 *     summary: Получить все протоколы совещаний с пагинацией, поиском и сортировкой
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1, minimum: 1 }
 *         description: Номер страницы
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 10, minimum: 1, maximum: 100 }
 *         description: Количество записей на странице
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *         description: Строка поиска (поиск по title, section, text, responsible, status)
 *       - in: query
 *         name: sortField
 *         schema: { type: string, default: 'id' }
 *         description: Поле для сортировки (id, title, section, text, plan_date, responsible, fact_date, status)
 *       - in: query
 *         name: sortDirection
 *         schema: { type: string, enum: ['ASC', 'DESC'], default: 'ASC' }
 *         description: Направление сортировки
 *     responses:
 *       200:
 *         description: Список протоколов совещаний с пагинацией
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 items:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/MeetingProtocol'
 *                 totalCount:
 *                   type: integer
 *                   description: Общее количество записей
 *                 pageNumber:
 *                   type: integer
 *                   description: Текущая страница
 *                 itemsPerPage:
 *                   type: integer
 *                   description: Количество записей на странице
 *                 totalPages:
 *                   type: integer
 *                   description: Общее количество страниц
 */
app.get('/api/protocols', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1
    const limit = Math.min(parseInt(req.query.limit) || 10, 100)
    const offset = (page - 1) * limit
    const search = req.query.search ? `%${req.query.search}%` : null

    const allowedFields = [
      'id',
      'title',
      'section',
      'text',
      'plan_date',
      'responsible',
      'fact_date',
      'status',
    ]
    let sortField = req.query.sortField || 'id'
    if (!allowedFields.includes(sortField)) {
      sortField = 'id'
    }
    let sortDirection = (req.query.sortDirection || 'ASC').toUpperCase()
    if (!['ASC', 'DESC'].includes(sortDirection)) {
      sortDirection = 'ASC'
    }

    // Базовый WHERE для поиска
    let whereClause = ''
    let queryParams = []
    if (search) {
      whereClause = `WHERE title ILIKE $1 OR section ILIKE $1 OR text ILIKE $1 OR responsible ILIKE $1 OR status ILIKE $1`
      queryParams.push(search)
    }

    // Подсчёт общего количества с учётом поиска
    const countQuery = `SELECT COUNT(*) FROM meeting_protocols ${whereClause}`
    const countResult = await pool.query(countQuery, search ? [search] : [])
    const total = parseInt(countResult.rows[0].count)

    // Получение данных с пагинацией, поиском и сортировкой
    const dataQuery = `
      SELECT * FROM meeting_protocols
      ${whereClause}
      ORDER BY ${sortField} ${sortDirection}
      LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}
    `
    const dataParams = [...queryParams, limit, offset]
    const result = await pool.query(dataQuery, dataParams)

    // Форматирование дат во всех строках
    const formattedRows = result.rows.map(formatDates)

    const totalPages = Math.ceil(total / limit)

    res.json({
      items: formattedRows,
      totalCount: total,
      pageNumber: page,
      itemsPerPage: limit,
      totalPages,
    })
  } catch (err) {
    console.error('GET /api/protocols error:', err.message)
    res.status(500).json({ error: err.message })
  }
})

/**
 * @swagger
 * /api/protocols/{id}:
 *   get:
 *     tags: [Protocols]
 *     summary: Получить протокол совещания по ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Протокол совещания
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: integer }
 *                 title: { type: string }
 *                 # ... (аналогично выше)
 */
app.get('/api/protocols/:id', async (req, res) => {
  try {
    const { id } = req.params
    const result = await pool.query('SELECT * FROM get_meeting_protocols($1)', [
      id,
    ])
    if (result.rows.length === 0)
      return res.status(404).json({ error: 'Not found' })

    const formattedRow = formatDates(result.rows[0])

    res.json(formattedRow)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * @swagger
 * /api/protocols:
 *   post:
 *     tags: [Protocols]
 *     summary: Добавить новый протокол совещания
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string, description: Название совещания }
 *               section: { type: string, description: Раздел совещания }
 *               text: { type: string, description: Текст поручения }
 *               plan_date: { type: string, format: date, description: Дата планового выполнения }
 *               responsible: { type: string, description: ФИО ответственного }
 *               fact_date: { type: string, format: date, description: Дата факта }
 *               status: { type: string, description: Статус поручения }
 *     responses:
 *       201:
 *         description: Созданный протокол
 */
app.post('/api/protocols', async (req, res) => {
  try {
    const { title, section, text, plan_date, responsible, fact_date, status } =
      req.body
    console.log('Attempting INSERT with data:', {
      title,
      section,
      text,
      plan_date,
      responsible,
      fact_date,
      status,
    })

    const result = await pool.query(
      'INSERT INTO meeting_protocols (title, section, text, plan_date, responsible, fact_date, status) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
      [title, section, text, plan_date, responsible, fact_date, status]
    )

    console.log('INSERT result:', result.rows)

    const formattedRow = formatDates(result.rows[0])

    res.status(201).json(formattedRow)
  } catch (err) {
    console.error('INSERT error:', err.message)
    res.status(500).json({ error: err.message })
  }
})

/**
 * @swagger
 * /api/protocols/{id}:
 *   put:
 *     tags: [Protocols]
 *     summary: Обновить протокол совещания по ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string, description: Название совещания (для обновления) }
 *               section: { type: string, description: Раздел совещания (для обновления) }
 *               text: { type: string, description: Текст поручения (для обновления) }
 *               plan_date: { type: string, format: date, description: Дата планового выполнения (для обновления) }
 *               responsible: { type: string, description: ФИО ответственного (для обновления) }
 *               fact_date: { type: string, format: date, description: Дата факта (для обновления) }
 *               status: { type: string, description: Статус поручения (для обновления) }
 *     responses:
 *       200:
 *         description: Обновленный протокол
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id: { type: integer }
 *                 title: { type: string }
 *                 section: { type: string }
 *                 text: { type: string }
 *                 plan_date: { type: string, format: date }
 *                 responsible: { type: string }
 *                 fact_date: { type: string, format: date }
 *                 status: { type: string }
 */
app.put('/api/protocols/:id', async (req, res) => {
  try {
    const { id } = req.params
    const { title, section, text, plan_date, responsible, fact_date, status } =
      req.body
    const result = await pool.query(
      'UPDATE meeting_protocols SET title = $1, section = $2, text = $3, plan_date = $4, responsible = $5, fact_date = $6, status = $7 WHERE id = $8 RETURNING *',
      [title, section, text, plan_date, responsible, fact_date, status, id]
    )
    if (result.rows.length === 0)
      return res.status(404).json({ error: 'Not found' })

    const formattedRow = formatDates(result.rows[0])

    res.json(formattedRow)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

/**
 * @swagger
 * /api/protocols/{id}:
 *   delete:
 *     tags: [Protocols]
 *     summary: Удалить протокол совещания по ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       204:
 *         description: Удалено
 */
app.delete('/api/protocols/:id', async (req, res) => {
  try {
    const { id } = req.params
    await pool.query('DELETE FROM meeting_protocols WHERE id = $1', [id])
    res.status(204).send()
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.listen(PORT, () => {
  console.log(`Server running on http://v324131.hosted-by-vdsina.com:${PORT}`)
  console.log(
    `Swagger docs: http://v324131.hosted-by-vdsina.com:${PORT}/api-docs`
  )
})
