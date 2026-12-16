package com.mywebsite.admin.handler;

import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentLiveRevisionConflictDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentWorkingCopyConflictDto;
import com.mywebsite.admin.exception.AdminLiveRevisionConflictException;
import com.mywebsite.admin.exception.AdminWorkingCopyConflictException;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.service.LocalizedMessageService;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    private final LocalizedMessageService localizedMessageService;

    public GlobalExceptionHandler(LocalizedMessageService localizedMessageService) {
        this.localizedMessageService = localizedMessageService;
    }

    /** 比 {@link BusinessException} 更具体，Spring 优先选它：409 同码，但 data 带当前 live 修订号。 */
    @ExceptionHandler(AdminLiveRevisionConflictException.class)
    public ResponseEntity<HttpMessageBody<AdminAgentLiveRevisionConflictDto>> handleLiveRevisionConflict(
            AdminLiveRevisionConflictException ex) {
        String message = localizedMessageService.getMessage(ex.getMessageKey(), ex.getMessageArgs());
        return ResponseEntity.status(GlobalExceptionHttpStatus.fromBusinessCode(ex.getCode()))
                .body(new HttpMessageBody<>(
                        ex.getCode(), message, new AdminAgentLiveRevisionConflictDto(ex.getCurrentLiveRevisionNo())));
    }

    @ExceptionHandler(AdminWorkingCopyConflictException.class)
    public ResponseEntity<HttpMessageBody<AdminAgentWorkingCopyConflictDto>> handleWorkingCopyConflict(
            AdminWorkingCopyConflictException ex) {
        String message = localizedMessageService.getMessage(ex.getMessageKey(), ex.getMessageArgs());
        return ResponseEntity.status(GlobalExceptionHttpStatus.fromBusinessCode(ex.getCode()))
                .body(new HttpMessageBody<>(
                        ex.getCode(), message, new AdminAgentWorkingCopyConflictDto(ex.getCurrentWorkingCopyHash())));
    }

    @ExceptionHandler(BusinessException.class)
    public ResponseEntity<HttpMessageBody<Void>> handleBusinessException(BusinessException ex) {
        String message = localizedMessageService.getMessage(ex.getMessageKey(), ex.getMessageArgs());
        return ResponseEntity.status(GlobalExceptionHttpStatus.fromBusinessCode(ex.getCode()))
                .body(new HttpMessageBody<>(ex.getCode(), message, null));
    }

    @ExceptionHandler({AccessDeniedException.class, AuthorizationDeniedException.class})
    public ResponseEntity<HttpMessageBody<Void>> handleAccessDenied(HttpServletRequest request, Exception ex) {
        String message = localizedMessageService.getMessage(request, ErrorCode.FORBIDDEN.getMessageKey());
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(new HttpMessageBody<>(ErrorCode.FORBIDDEN.getCode(), message, null));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<HttpMessageBody<Void>> handleValidation(MethodArgumentNotValidException ex) {
        String resolved = ex.getBindingResult().getFieldErrors().isEmpty()
                ? localizedMessageService.getMessage(ErrorCode.BAD_REQUEST.getMessageKey())
                : ex.getBindingResult().getFieldErrors().getFirst().getDefaultMessage();
        return ResponseEntity.badRequest().body(new HttpMessageBody<>(ErrorCode.BAD_REQUEST.getCode(), resolved, null));
    }

    /** 非法 JSON / Appearance 未知键等反序列化失败 → 4xx（fail-closed）。 */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<HttpMessageBody<Void>> handleNotReadable(HttpMessageNotReadableException ex) {
        String message = localizedMessageService.getMessage(ErrorCode.BAD_REQUEST.getMessageKey());
        return ResponseEntity.badRequest().body(new HttpMessageBody<>(ErrorCode.BAD_REQUEST.getCode(), message, null));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<HttpMessageBody<Void>> handleException(Exception ex) {
        log.error("Unhandled exception", ex);
        String message = localizedMessageService.getMessage(ErrorCode.SYSTEM_ERROR.getMessageKey());
        return ResponseEntity.internalServerError().body(new HttpMessageBody<>(ErrorCode.SYSTEM_ERROR.getCode(), message, null));
    }
}
