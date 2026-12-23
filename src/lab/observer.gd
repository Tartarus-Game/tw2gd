# Appended to main.gd for validation builds only.
func capture(kind: String, site: String, arguments: Array) -> void:
	var states := []
	for actor in get_children():
		states.append(actor.snapshot())
	print("TW2GD_EVENT ", JSON.stringify([frame, kind, site, arguments, states], "", true, true))
