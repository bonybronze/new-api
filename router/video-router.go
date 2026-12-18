package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"

	"github.com/gin-gonic/gin"
)

func SetVideoRouter(router *gin.Engine) {
	// Video proxy: accepts either session auth (dashboard) or token auth (API clients)
	videoProxyRouter := router.Group("/v1")
	videoProxyRouter.Use(middleware.RouteTag("relay"))
	videoProxyRouter.Use(middleware.TokenOrUserAuth())
	{
		videoProxyRouter.GET("/videos/:task_id/content", controller.VideoProxy)
	}

	videoV1Router := router.Group("/v1")
	videoV1Router.Use(middleware.RouteTag("relay"))
	videoV1Router.Use(middleware.TokenAuth(), middleware.ChannelPause(), middleware.Distribute())
	{
		videoV1Router.POST("/video/generations", controller.RelayTask)
		videoV1Router.GET("/video/generations/:task_id", controller.RelayTaskFetch)
		videoV1Router.POST("/videos/:video_id/remix", controller.RelayTask)
	}
	// openai compatible API video routes
	// docs: https://platform.openai.com/docs/api-reference/videos/create
	{
		videoV1Router.POST("/videos", controller.RelayTask)
		videoV1Router.GET("/videos/:task_id", controller.RelayTaskFetch)
	}

	happyWanSubmitRouter := router.Group("/api/v1/services/aigc/video-generation")
	happyWanSubmitRouter.Use(middleware.RouteTag("relay"))
	happyWanSubmitRouter.Use(middleware.TokenAuth(), middleware.ChannelPause(), middleware.Distribute())
	{
		happyWanSubmitRouter.POST("/video-synthesis", controller.RelayTask)
	}
	happyWanTaskRouter := router.Group("/api/v1/tasks")
	happyWanTaskRouter.Use(middleware.RouteTag("relay"), middleware.TokenAuth())
	{
		happyWanTaskRouter.GET("/:task_id", controller.RelayHappyWanTaskFetch)
	}

	// Volcengine content-generation compatibility routes. These reuse the
	// existing task relay and storage pipeline while preserving the official
	// request/response contract expected by a DoubaoVideo downstream channel.
	doubaoV3Router := router.Group("/api/v3/contents/generations")
	doubaoV3Router.Use(middleware.RouteTag("relay"))
	doubaoV3CreateRouter := doubaoV3Router.Group("")
	doubaoV3CreateRouter.Use(middleware.DoubaoAPIKeyHeader(), middleware.TokenAuth(), middleware.ChannelPause(), middleware.DoubaoVideoProtocolConvert(), middleware.Distribute())
	{
		doubaoV3CreateRouter.POST("/tasks", middleware.DoubaoVideoCreateResponseConvert(), controller.RelayTask)
	}
	doubaoV3FetchRouter := doubaoV3Router.Group("")
	doubaoV3FetchRouter.Use(middleware.DoubaoAPIKeyHeader(), middleware.TokenAuth(), middleware.ChannelPause(), middleware.DoubaoVideoProtocolConvert(), middleware.Distribute())
	{
		doubaoV3FetchRouter.GET("/tasks/:task_id", controller.RelayDoubaoVideoTaskFetch)
	}
	doubaoV3ReadRouter := doubaoV3Router.Group("")
	doubaoV3ReadRouter.Use(middleware.DoubaoAPIKeyHeader(), middleware.TokenAuth())
	{
		doubaoV3ReadRouter.GET("/tasks", controller.ListDoubaoVideoTasks)
		doubaoV3ReadRouter.DELETE("/tasks/:task_id", controller.DeleteDoubaoVideoTask)
	}

	klingV1Router := router.Group("/kling/v1")
	klingV1Router.Use(middleware.RouteTag("relay"))
	klingV1Router.Use(middleware.KlingRequestConvert(), middleware.TokenAuth(), middleware.ChannelPause(), middleware.Distribute())
	{
		klingV1Router.POST("/videos/text2video", controller.RelayTask)
		klingV1Router.POST("/videos/image2video", controller.RelayTask)
		klingV1Router.GET("/videos/text2video/:task_id", controller.RelayTaskFetch)
		klingV1Router.GET("/videos/image2video/:task_id", controller.RelayTaskFetch)
	}

	// Jimeng official API routes - direct mapping to official API format
	jimengOfficialGroup := router.Group("jimeng")
	jimengOfficialGroup.Use(middleware.RouteTag("relay"))
	jimengOfficialGroup.Use(middleware.JimengRequestConvert(), middleware.TokenAuth(), middleware.ChannelPause(), middleware.Distribute())
	{
		// Maps to: /?Action=CVSync2AsyncSubmitTask&Version=2022-08-31 and /?Action=CVSync2AsyncGetResult&Version=2022-08-31
		jimengOfficialGroup.POST("/", controller.RelayTask)
	}
}
