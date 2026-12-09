package controller

import (
	"fmt"

	"github.com/QuantumNous/new-api/relay"
	"github.com/gin-gonic/gin"
)

func RelayHappyWanTaskFetch(c *gin.Context) {
	if taskErr := relay.RelayHappyWanTaskFetch(c); taskErr != nil {
		requestID := fmt.Sprintf("newapi-%s", c.Param("task_id"))
		c.JSON(taskErr.StatusCode, gin.H{
			"code":       taskErr.Code,
			"message":    taskErr.Message,
			"request_id": requestID,
		})
	}
}
