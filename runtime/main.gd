extends Node

signal tick
var frame := 0

func _ready() -> void:
	for actor in get_children():
		actor.initialize()
	for actor in get_children():
		actor.green_flag()
	_observe()

func _physics_process(_delta: float) -> void:
	frame += 1
	tick.emit()
	_observe()

func _observe() -> void:
	for actor in get_children():
		actor.refresh()
	if "--trace" in OS.get_cmdline_user_args():
		var states := []
		for actor in get_children():
			states.append(actor.snapshot())
		print("TW2GD ", JSON.stringify([frame, states], "", true, true))

func wait_seconds(seconds: float) -> void:
	var until := frame + maxi(1, ceili(seconds * Engine.physics_ticks_per_second))
	while frame < until:
		await tick

var keys_down := {}
var timer_start := 0

func _input(event: InputEvent) -> void:
	if event is InputEventKey:
		if event.pressed:
			keys_down[event.keycode] = true
		else:
			keys_down.erase(event.keycode)
