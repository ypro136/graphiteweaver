"""Protocol message validation."""

from typing import Any

from .messages import ProtocolMessageType


class ProtocolValidator:
    """Validates protocol messages against schema."""
    
    @staticmethod
    def validate(message: dict[str, Any]) -> tuple[bool, str | None]:
        """Validate a protocol message."""
        try:
            # Basic structure validation
            if "type" not in message:
                return False, "Missing 'type' field"
            
            if "id" not in message:
                return False, "Missing 'id' field"
            
            if "timestamp" not in message:
                return False, "Missing 'timestamp' field"
            
            if "payload" not in message:
                return False, "Missing 'payload' field"
            
            # Validate message type
            try:
                ProtocolMessageType(message["type"])
            except ValueError:
                return False, f"Unknown message type: {message['type']}"
            
            return True, None
            
        except Exception as e:
            return False, f"Validation error: {str(e)}"
    
    @staticmethod
    def validate_payload(message_type: str, payload: dict[str, Any]) -> tuple[bool, str | None]:
        """Validate payload for a specific message type."""
        # Could add specific payload validation per message type
        return True, None