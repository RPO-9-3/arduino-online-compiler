package config

import (
	"fmt"
	"os"
)

type Config struct {
	RabbitMQURL       string
	CompileQueue      string
	ResultQueue       string
	Concurrency       int
	CompilationTimeout int
}

func Load() *Config {
	return &Config{
		RabbitMQURL:       getEnv("RABBITMQ_URL", "amqp://admin:rabbit_pass_123@localhost:5672/"),
		CompileQueue:      getEnv("RABBITMQ_COMPILE_QUEUE", "compile_tasks"),
		ResultQueue:       getEnv("RABBITMQ_RESULT_QUEUE", "compile_results"),
		Concurrency:       getEnvInt("WORKER_CONCURRENCY", 4),
		CompilationTimeout: getEnvInt("WORKER_COMPILATION_TIMEOUT", 60),
	}
}

func getEnv(key, fallback string) string {
	if value, exists := os.LookupEnv(key); exists {
		return value
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if value, exists := os.LookupEnv(key); exists {
		var result int
		if _, err := fmt.Sscanf(value, "%d", &result); err == nil {
			return result
		}
	}
	return fallback
}