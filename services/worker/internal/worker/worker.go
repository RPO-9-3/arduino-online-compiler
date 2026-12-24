package worker

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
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
	TaskID       string `json:"task_id"`
	Status       string `json:"status"`      
	Logs         string `json:"logs"`         
	FirmwareSize int    `json:"firmware_size_bytes"`
	FirmwareHex  string `json:"firmware_hex"` 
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
	return &Worker{config: cfg, conn: conn, ch: ch}, nil
}

func (w *Worker) Start() {
	_, err := w.ch.QueueDeclare(w.config.CompileQueue, true, false, false, false, nil)
	if err != nil {
		log.Fatalf("Failed to declare queue: %v", err)
	}
	_, err = w.ch.QueueDeclare(w.config.ResultQueue, true, false, false, false, nil)
	if err != nil {
		log.Fatalf("Failed to declare result queue: %v", err)
	}
	err = w.ch.Qos(w.config.Concurrency, 0, false)
	if err != nil {
		log.Fatalf("Failed to set QoS: %v", err)
	}
	msgs, err := w.ch.Consume(w.config.CompileQueue, "", false, false, false, false, nil)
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
		msg.Nack(false, true) 
		return
	}
	log.Printf("Processing task %s for project %s", task.TaskID, task.ProjectID)

	result := w.compile(task)

	resultBytes, err := json.Marshal(result)
	if err != nil {
		log.Printf("Failed to marshal result: %v", err)
		msg.Nack(false, true)
		return
	}

	err = w.ch.Publish("", w.config.ResultQueue, false, false, amqp.Publishing{
		ContentType: "application/json",
		Body:        resultBytes,
	})
	if err != nil {
		log.Printf("Failed to publish result: %v", err)
		msg.Nack(false, true)
		return
	}

	msg.Ack(false)
	log.Printf("Task %s completed -> %s", task.TaskID, result.Status)
}

func (w *Worker) compile(task Task) Result {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	volume := os.Getenv("VOLUME_NAME")

	var hostDir, containerDir, mountArg string
	if volume != "" {
		hostDir = filepath.Join("/sketch", task.TaskID, "sketch")
		containerDir = "/sketch/" + task.TaskID + "/sketch"
		mountArg = volume + ":/sketch"
	} else {
		tmp, err := os.MkdirTemp("", "compile-"+task.TaskID)
		if err != nil {
			return Result{TaskID: task.TaskID, Status: "error", Logs: fmt.Sprintf("Temp dir error: %v", err)}
		}
		defer os.RemoveAll(tmp)
		hostDir = tmp
		containerDir = "/sketch"
		mountArg = tmp + ":/sketch"
	}

	if err := os.MkdirAll(hostDir, 0755); err != nil {
		return Result{TaskID: task.TaskID, Status: "error", Logs: fmt.Sprintf("Mkdir error: %v", err)}
	}
	if err := os.WriteFile(filepath.Join(hostDir, "sketch.ino"), []byte(task.Code), 0644); err != nil {
		return Result{TaskID: task.TaskID, Status: "error", Logs: fmt.Sprintf("Write file error: %v", err)}
	}

	if volume != "" {
		defer os.RemoveAll(filepath.Join("/sketch", task.TaskID))
	}

	cmd := exec.CommandContext(ctx, "docker", "run", "--rm",
		"-v", mountArg,
		"arduino-compiler",
		"bash", "-c", fmt.Sprintf(
			"cd %s && arduino-cli compile --fqbn %s --output-dir ./out sketch.ino 2>&1",
			containerDir, task.BoardType,
		),
	)

	output, err := cmd.CombinedOutput()
	logs := string(output)

	if err != nil {
		log.Printf("Compilation failed for task %s: %v\n---OUTPUT---\n%s", task.TaskID, err, logs)
	}

	firmwareSize := 0
	re := regexp.MustCompile(`Sketch uses (\d+) bytes`)
	if m := re.FindStringSubmatch(logs); len(m) > 1 {
		if size, err := strconv.Atoi(m[1]); err == nil {
			firmwareSize = size
		}
	}

	firmwareHex := ""
	hexBytes, rerr := os.ReadFile(filepath.Join(hostDir, "out", "sketch.ino.hex"))
	if rerr == nil {
		firmwareHex = base64.StdEncoding.EncodeToString(hexBytes)
	} else {
		log.Printf("hex read error: %v", rerr)
	}
	status := "success"
	if err != nil && !strings.Contains(logs, "Sketch uses") {
		status = "error"
	}

	return Result{
		TaskID:       task.TaskID,
		Status:       status,
		Logs:         logs,
		FirmwareSize: firmwareSize,
		FirmwareHex:  firmwareHex,
	}
}

func (w *Worker) Stop() {
	w.ch.Close()
	w.conn.Close()
}