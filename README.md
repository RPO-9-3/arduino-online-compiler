# Arduino Cloud Compiler

Онлайн-компилятор кода Arduino с облачной средой выполнения. Позволяет писать, компилировать и анализировать скетчи прямо в браузере или мобильном приложении без необходимости устанавливать Arduino IDE на локальную машину.

## Описание проекта

Проект разработан в рамках учебной практики и демонстрирует навыки:
- построения микросервисной архитектуры;
- работы с разными языками программирования в рамках одной системы;
- интеграции с Docker, очередями сообщений и WebSocket;
- создания кроссплатформенных клиентов (Web + Mobile)

Пользователь пишет код в веб-редакторе, выбирает тип платы, нажимает "Компилировать" — и получает в реальном времени лог сборки, ошибки с привязкой к строкам и размер итоговой прошивки.

## Технологический стек

| Компонент          | Технология                          | 
|--------------------|-------------------------------------|
| API Gateway        | Python 3.14 + FastAPI               | 
| Worker (компиляция)| Go 1.21                             | 
| Web-клиент         | React + TypeScript + Monaco Editor  | 
| Mobile-клиент      | Flutter (Dart)                      | 
| База данных        | PostgreSQL 15                       | 
| Кэш / Pub-Sub      | Redis 7                             | 
| Очередь задач      | RabbitMQ 3                          |
| Изоляция           | Docker                              | 

## Быстрый старт

### 1. Поднять инфраструктуру
```bash
cd arduino-cloud-compiler
docker-compose up -d
```

### 2. Запустить Python-сервис
```bash
cd services/api-gateway
python -m venv venv
source venv/bin/activate  
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### 3. Запустить Go-воркер
```bash
cd services/worker
go run cmd/worker/main.go
```

### 4. Запустить Web-клиент
```bash
cd clients/web
npm install
npm run dev
```

## Основные API Endpoints (планируемые)

| Метод  | Путь                        | Описание                       |
|--------|-----------------------------|--------------------------------|
| POST   | /api/auth/register          | Регистрация пользователя       |
| POST   | /api/auth/login             | Получение JWT-токена           |
| GET    | /api/projects               | Список проектов пользователя   |
| POST   | /api/projects               | Создать новый проект           |
| GET    | /api/projects/{id}          | Получить проект по ID          |
| PUT    | /api/projects/{id}          | Обновить код проекта           |
| POST   | /api/compile                | Отправить задачу компиляции    |
| WS     | /ws/logs/{task_id}          | Стриминг логов компиляции      |
