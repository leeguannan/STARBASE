using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Starbase.Presentation.HUD
{
    /// <summary>Lightweight spring on the graphic itself: crisp compression on press, short elastic recovery.</summary>
    public sealed class BlueprintPressFeedback : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
    {
        private const float PressedScale = 0.955f;
        private const float ReleaseSpeed = 18f;
        private Selectable _selectable;
        private Vector3 _rest = Vector3.one;
        private float _velocity;
        private bool _held;

        private void Awake()
        {
            _rest = transform.localScale;
            _selectable = GetComponent<Selectable>();
        }

        public void OnPointerDown(PointerEventData eventData)
        {
            if (_selectable != null && !_selectable.interactable) { return; }
            _held = true;
            _velocity = -9f;
        }

        public void OnPointerUp(PointerEventData eventData) { _held = false; }
        public void OnPointerExit(PointerEventData eventData) { _held = false; }

        private void OnDisable()
        {
            _held = false;
            _velocity = 0f;
            transform.localScale = _rest;
        }

        private void Update()
        {
            float dt = Mathf.Min(0.033f, Time.unscaledDeltaTime);
            if (dt <= 0f) { return; }
            float target = _held ? PressedScale : 1f;
            float current = transform.localScale.x / Mathf.Max(0.0001f, _rest.x);
            // Damped spring with a small overshoot on release; stiffness rises while held for an immediate press.
            float stiffness = _held ? 720f : 340f;
            float damping = _held ? 46f : 24f;
            _velocity += ((target - current) * stiffness - _velocity * damping) * dt;
            current += _velocity * dt;
            if (!_held && Mathf.Abs(current - 1f) < 0.0008f && Mathf.Abs(_velocity) < 0.01f) { current = 1f; _velocity = 0f; }
            transform.localScale = _rest * current;
        }
    }
}
