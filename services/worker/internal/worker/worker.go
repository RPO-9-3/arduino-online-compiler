package worker

import (
"encoding/json"
"fmt"
"log"
"time"

amqp "github.com/rabbitmq/amqp091-go"
"github.com/a7eul/arduino-cloud-compiler/worker/internal/config"
)

type Task struct {
TaskID    string `json:"task_id"`
ProjectID string `json:"project_id"`
Code      string `json:"code"`
BoardType string `json:"board_type"`
}

type Result struct {
TaskID          string `json:"task_id"`
Status          string `json:"status"`
Logs            string `json:"logs"`
FirmwareSize    int    `json:"firmware_size_bytes"`
}

type Worker struct {
config *config.Config
conn   *amqp.Connection
ch     *amqp.Channel
}

func New() (*Worker, error) {
cfg := config.Load()

conn, err := amqp.Dial(cfg.RabbitMQURL)
if err != nil {
return nil, fmt.Errorf("failed to connect to RabbitMQ: %w", err)
}

ch, err := conn.Channel()
if err != nil {
return nil, fmt.Errorf("failed to open channel: %w", err)
}

return &Worker{
config: cfg,
conn:   conn,
ch:     ch,
}, nil
}

func (w *Worker) Start() {
_, err := w.ch.QueueDeclare(
w.config.CompileQueue,
true,  // durable
false, // delete when unused
false, // exclusive
false, // no-wait
nil,
)
if err != nil {
log.Fatalf("Failed to declare queue: %v", err)
}

_, err = w.ch.QueueDeclare(
w.config.ResultQueue,
true,
false,
false,
false,
nil,
)
if err != nil {
log.Fatalf("Failed to declare result queue: %v", err)
}

err = w.ch.Qos(
w.config.Concurrency, // prefetch count
0,                    // prefetch size
false,                // global
)
if err != nil {
log.Fatalf("Failed to set QoS: %v", err)
}

msgs, err := w.ch.Consume(
w.config.CompileQueue,
"",    // consumer
false, // auto-ack
false, // exclusive
false, // no-local
false, // no-wait
nil,
)
if err != nil {
log.Fatalf("Failed to register consumer: %v", err)
}

log.Printf("Worker started, listening on queue '%s'...", w.config.CompileQueue)

for msg := range msgs {
go w.handleTask(msg)
}
}

func (w *Worker) handleTask(msg amqp.Delivery) {
var task Task
if err := json.Unmarshal(msg.Body, &task); err != nil {
log.Printf("Failed to unmarshal task: %v", err)
msg.Nack(false, false)
return
}

log.Printf("Processing task %s for project %s", task.TaskID, task.ProjectID)

// Эмуляция компиляции
result := w.emulateCompilation(task)

resultBytes, err := json.Marshal(result)
if err != nil {
log.Printf("Failed to marshal result: %v", err)
msg.Nack(false, false)
return
}

err = w.ch.Publish(
"",
w.config.ResultQueue,
false,
false,
amqp.Publishing{
ContentType: "application/json",
Body:        resultBytes,
},
)
if err != nil {
log.Printf("Failed to publish result: %v", err)
msg.Nack(false, false)
return
}

msg.Ack(false)
log.Printf("Task %s completed", task.TaskID)
}

func (w *Worker) emulateCompilation(task Task) Result {
log.Printf("Compiling project %s (board: %s)...", task.ProjectID, task.BoardType)

// Имитация задержки компиляции
time.Sleep(3 * time.Second)

return Result{
TaskID:       task.TaskID,
Status:       "success",
Logs:         "Compilation successful\nBinary size: 2048 bytes\nNo errors or warnings",
FirmwareSize: 2048,
}
}

func (w *Worker) Stop() {
w.ch.Close()
w.conn.Close()
}