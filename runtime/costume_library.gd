extends Resource
# Editor-visible asset resource. Godot's Inspector can edit textures, names,
# exact double-precision centers and audio streams without changing logic.
@export var costume_names: PackedStringArray
@export var textures: Array[Texture2D]
@export var center_x: PackedFloat64Array
@export var center_y: PackedFloat64Array
@export var bitmap_resolution: PackedFloat64Array
@export var vector_format: PackedByteArray
@export var sound_names: PackedStringArray
@export var streams: Array[AudioStream]

# Text .tres parsing can lose one ULP in a decimal even though the field
# is Float64. The mirror is parsed identically to the editable field; when
# it still matches, recover the original IEEE bits. An Inspector edit
# intentionally takes precedence over the original.
@export_storage var original_x_display: PackedFloat64Array
@export_storage var original_y_display: PackedFloat64Array
@export_storage var original_resolution_display: PackedFloat64Array
@export_storage var original_x_bits: PackedByteArray
@export_storage var original_y_bits: PackedByteArray
@export_storage var original_resolution_bits: PackedByteArray

static func exact_unedited(value: float, index: int, mirror: PackedFloat64Array, bits: PackedByteArray) -> float:
	if index<mirror.size() and index*8+8<=bits.size() and is_same(value,mirror[index]):
		if value==0.0 and not is_same(1.0/value,1.0/mirror[index]):
			return value
		return bits.decode_double(index*8)
	return value

func costumes() -> Array:
	var result: Array=[]
	for i in textures.size():
		result.append([textures[i],exact_unedited(center_x[i],i,original_x_display,original_x_bits),exact_unedited(center_y[i],i,original_y_display,original_y_bits),exact_unedited(bitmap_resolution[i],i,original_resolution_display,original_resolution_bits),costume_names[i],bool(vector_format[i])])
	return result

func sounds() -> Array:
	var result: Array=[]
	for i in streams.size():
		result.append([sound_names[i],streams[i]])
	return result
